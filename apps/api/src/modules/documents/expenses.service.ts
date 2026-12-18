import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type ExpenseAction,
  type ExpenseChanged,
  type ExpenseConfirmed,
  type ExpenseFields,
  type RateLine,
  type ExpenseRefusal,
  type ExpenseSnapshot,
  type ScannedExpense,
  type SupplierCheck,
  confirmedEurCents,
  decideExpense,
  expenseEuro,
  EXPENSE_NOT_MOVED_MESSAGE,
  expensePlaces,
  expenseTableRows,
  moveTargetOf,
  problemCounts,
  rateDateOf,
  supplierIdentity,
  recipientOf,
  suggestedRejectReason,
  supplierLine,
  viesQuestion,
} from '@invoicely/domain/expense';
import {
  CONFIRMED_EXPENSES_PAGE_SIZE,
  EIK_FIELDS,
  type ConfirmExpense,
  type ConfirmedExpenses,
  type DismissExpenseProblem,
  ERROR_STATUS,
  EURO,
  EXPENSE_FILE_MAX_BYTES,
  EXPENSE_NOT_FOUND_MESSAGE,
  EXPENSE_VERSION_CONFLICT_MESSAGE,
  type Expense,
  type ExpenseVersion,
  FILE_EMPTY_MESSAGE,
  FILE_NOT_UPLOADED_MESSAGE,
  FILE_TOO_LARGE_MESSAGE,
  type PendingExpense,
  type MoveExpense,
  type PendingExpenses,
  type RejectExpense,
  type RescanExpense,
  UNSUPPORTED_FILE_TYPE_MESSAGE,
  type UpdateExpense,
  type UploadedExpense,
  VALIDATION_FAILED_MESSAGE,
  expenseFileTypeOf,
  localDateSchema,
  uuidSchema,
} from '@invoicely/shared';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock, sofiaDate } from '../../common/clock/index.js';
import { type AiCompanyTx, type CompanyTx, Database, type SystemCompanyTx, uuidV7 } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { withIdempotency } from '../../common/idempotency/index.js';
import { type ExpenseScanData, Jobs, jobLog, safeErrorText } from '../../common/jobs/index.js';
import { ViesClient } from '../../common/registry/index.js';
import { validationFailedOf } from '../../common/validation/index.js';
import { companiesQueries } from '../companies/index.js';
import { CounterpartiesService, counterpartiesQueries } from '../counterparties/index.js';
import { FilesService, type PageToStore, type StoredFilePage, filesQueries } from '../files/index.js';
import { FxService } from '../fx/index.js';
import * as documentsQueries from './documents.queries.js';
import { EXPENSE_SCANNER, type ExpenseScanner, SCAN_MAX_PAGES, type ScanPage, ScanRefusedError, scanResultSchema } from './expense-scanner.js';
import * as repository from './expenses.repository.js';
import { pageImagesOf } from './page-images.js';

function notFound(): AppError {
  return new AppError({ code: 'NOT_FOUND', status: 404, message: EXPENSE_NOT_FOUND_MESSAGE });
}

// A refusal of the rule of the expense as the answer of the api.
function refused(refusal: ExpenseRefusal): AppError {
  if (refusal.code === 'VALIDATION_FAILED' && refusal.field !== undefined) {
    const fields = [{ path: refusal.field, code: 'INVALID', message: refusal.message }];
    return new AppError({ code: 'VALIDATION_FAILED', status: 400, message: VALIDATION_FAILED_MESSAGE, details: { fields } });
  }
  return new AppError({ code: refusal.code, status: ERROR_STATUS[refusal.code], message: refusal.message });
}

// The form of an expense as the rule reads it: the supplier is the one printed in the document.
function fieldsOf(row: repository.ExpenseRow, lines: readonly RateLine[]): ExpenseFields {
  return {
    kind: row.kind,
    supplierName: row.supplier?.name ?? null,
    supplierEik: row.supplier?.eik ?? null,
    supplierVatNumber: row.supplier?.vatNumber ?? null,
    supplierCountry: row.supplier?.country ?? null,
    supplierIban: row.supplierIban,
    supplierStreet: row.supplier?.street ?? null,
    supplierStreetNumber: row.supplier?.streetNumber ?? null,
    supplierCity: row.supplier?.city ?? null,
    supplierPostalCode: row.supplier?.postalCode ?? null,
    supplierRegion: row.supplier?.region ?? null,
    recipientName: row.recipient?.name ?? null,
    recipientEik: row.recipient?.eik ?? null,
    recipientVatNumber: row.recipient?.vatNumber ?? null,
    number: row.number,
    issueDate: row.issueDate,
    taxEventDate: row.taxEventDate,
    receivedDate: row.receivedDate,
    dueDate: row.dueDate,
    description: row.description,
    correctedNumber: row.correctedNumber,
    correctedIssueDate: row.correctedIssueDate,
    currency: row.currency,
    lines: lines.map((line) => ({ treatmentId: line.treatmentId, netCents: line.netCents, vatCents: line.vatCents })),
    grossCents: row.grossCents,
  };
}

interface ExpenseRead {
  readonly row: repository.ExpenseRow;
  readonly snapshot: ExpenseSnapshot;
  readonly fileName: string;
  readonly pages: readonly StoredFilePage[];
}

// A file as it came with an upload: its bytes and the name it has on the machine of the user.
export interface UploadedFile {
  readonly bytes: Uint8Array;
  readonly originalName: string;
}

export function fileTooLarge(): AppError {
  return new AppError({ code: 'FILE_TOO_LARGE', status: 400, message: FILE_TOO_LARGE_MESSAGE });
}

// A transaction of a person or of the system on one company: the check of the supplier runs in either.
type CompanyRun = <T>(work: (tx: CompanyTx | SystemCompanyTx) => Promise<T>) => Promise<T>;

// What the rule looks at of an expense at the end of its scan: that it is being scanned, the day it was received, the
// notes it has and the treatments of an expense in force. Its other values are replaced by the scan or left as they
// are, so they are not read.
function scanSnapshot(
  held: repository.ExpenseToScan,
  today: string,
  company: ExpenseSnapshot['company'] = { name: null, eik: null, vatNumber: null },
  treatments: ExpenseSnapshot['treatments'] = [],
): ExpenseSnapshot {
  return {
    status: held.status,
    everConfirmed: false,
    comparing: false,
    otherCompanies: [],
    fields: {
      kind: null, supplierName: null, supplierEik: null, supplierVatNumber: null, supplierCountry: null, supplierIban: null,
      supplierStreet: null, supplierStreetNumber: null, supplierCity: null, supplierPostalCode: null, supplierRegion: null,
      recipientName: null, recipientEik: null, recipientVatNumber: null, number: null,
      issueDate: null, taxEventDate: null, receivedDate: held.receivedDate, dueDate: null, description: null, correctedNumber: null,
      correctedIssueDate: null, currency: null, lines: [], grossCents: null,
    },
    scanNotes: held.scanNotes,
    fieldSources: {},
    dismissed: [],
    treatments,
    company,
    supplierCheck: null,
    counterparty: null,
    duplicates: [],
    rate: null,
    today,
  };
}

// The pages of the file of an expense that are its own.
function ownPages(row: repository.ExpenseRow, pages: readonly StoredFilePage[]): StoredFilePage[] {
  const own = row.pageNumbers;
  return pages.filter((page) => page.fileId === row.fileId && (own === null || own.includes(page.pageNumber)));
}

// The cursor of the next page of the table „Потвърдени“: the date of issue and the id of the last row of the page, the
// two the table is ordered by. A text that is not a cursor is 400 VALIDATION_FAILED on the field `cursor`.
const placeSchema = z.tuple([localDateSchema, uuidSchema]);

const cursorSchema = z.object({ cursor: z.string().refine((text) => placeSchema.safeParse(text.split('_')).success) });

function positionOfCursor(cursor: string | undefined): repository.ConfirmedExpensesPosition | null {
  if (cursor === undefined) return null;
  const parsed = cursorSchema.safeParse({ cursor });
  if (!parsed.success) throw validationFailedOf(cursorSchema, parsed.error, { cursor });
  const [tableDate, id] = placeSchema.parse(cursor.split('_'));
  return { tableDate, id };
}

// The expenses of a company (GLOSSARY „Разход“): the only writer of the documents with the direction `expense`
// (ADR-0004). An uploaded file becomes an expense „Сканира се“; the job of the queue documents.scan makes the images
// of its pages, asks the scanner and leaves the expense „Чака потвърждение“ with what the scan read: written by the AI
// (the audit says so), by the rule of the expense. A file with several documents gives an expense for each.
@Injectable()
export class ExpensesService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly jobs: Jobs,
    private readonly files: FilesService,
    @Inject(EXPENSE_SCANNER) private readonly scanner: ExpenseScanner,
    private readonly vies: ViesClient,
    private readonly counterparties: CounterpartiesService,
    private readonly rates: FxService,
  ) {}

  // POST /companies/{companyId}/expenses with Idempotency-Key: keeps the file, adds an expense „Сканира се“ and sends
  // its scan, all in one transaction. A file the company already has an expense of (the same bytes) adds nothing and
  // answers with that expense. What the file is, is read from its bytes: a PDF, a JPG or a PNG, not empty, up to 20 MB.
  async upload(user: AuthUser, companyId: string, file: UploadedFile | null, key: string): Promise<unknown> {
    if (file === null) throw new AppError({ code: 'FILE_NOT_UPLOADED', status: 422, message: FILE_NOT_UPLOADED_MESSAGE });
    if (file.bytes.byteLength === 0) throw new AppError({ code: 'FILE_EMPTY', status: 400, message: FILE_EMPTY_MESSAGE });
    if (file.bytes.byteLength > EXPENSE_FILE_MAX_BYTES) throw fileTooLarge();
    const mime = expenseFileTypeOf(file.bytes);
    if (mime === null) throw new AppError({ code: 'UNSUPPORTED_FILE_TYPE', status: 400, message: UNSUPPORTED_FILE_TYPE_MESSAGE });

    const at = this.clock.now();
    const sha256 = createHash('sha256').update(file.bytes).digest('hex');
    const request = { key, action: `POST /companies/${companyId}/expenses`, body: { sha256, name: file.originalName }, companyId, at };
    return this.db.withCompanyTx({ userId: user.id, companyId }, (tx) =>
      withIdempotency(tx, request, 200, async (): Promise<UploadedExpense> => {
        const stored = await this.files.store(tx, { bytes: file.bytes, mime, originalName: file.originalName });
        await repository.lockFile(tx, stored.id);
        const known = await repository.findExpenseOfFile(tx, stored.id);
        if (known !== null) return { expenseId: known.id, status: known.status, alreadyUploaded: true };
        const id = uuidV7(at.getTime());
        await repository.insertScanningExpense(tx, { id, at, fileId: stored.id, receivedDate: sofiaDate(at) });
        await this.jobs.enqueueExpenseScan(tx, id);
        return { expenseId: id, status: 'scanning', alreadyUploaded: false };
      }),
    );
  }

  // GET /companies/{companyId}/expenses/pending: what is being scanned or awaits a confirmation, from the newest
  // upload down, each with the image of its first page once the job has made it, and how many errors and warnings it
  // has: the count of the rule of the expense, the same one its drawer shows. The addresses of the images are signed
  // after the transaction: it is a network call.
  async pending(user: AuthUser, companyId: string, apiOrigin: string): Promise<PendingExpenses> {
    const read = () =>
      this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
        const rows = await repository.listPendingExpenses(tx);
        const fileIds = [...new Set(rows.map((row) => row.fileId))];
        const files = await filesQueries.list(tx, fileIds);
        return { rows, snapshots: await this.snapshotsOf(tx, rows), names: new Map(files.map((file) => [file.id, file.originalName])), pages: await this.files.pagesOfFiles(tx, fileIds) };
      });
    let first = await read();
    if (await this.loadRates(first.snapshots)) first = await read();
    const { rows, snapshots, names, pages } = first;
    // Of each expense the first page that is its own: two expenses of one file show two different pages.
    const firstPages = rows.map((row) => ownPages(row, pages)[0] ?? null);
    const shown = firstPages.filter((page) => page !== null);
    const urls = await this.files.signedUrlsOf(shown.map((page) => page.image), apiOrigin);
    const items = rows.map((row, at): PendingExpense => {
      const page = firstPages[at] ?? null;
      const first = page === null ? undefined : { page, signed: urls[shown.indexOf(page)] };
      const snapshot = snapshots[at];
      const counts = problemCounts(snapshot === undefined ? [] : decideExpense(snapshot, { type: 'problems' }).problems);
      return {
        id: row.id,
        status: row.status === 'scanning' ? 'scanning' : 'awaiting_confirmation',
        fileName: names.get(row.fileId) ?? '',
        uploadedAt: row.uploadedAt.toISOString(),
        firstPage: first?.signed === undefined ? null : { ...first.signed, width: first.page.width, height: first.page.height },
        kind: row.kind,
        supplierName: row.supplier?.name ?? null,
        number: row.number,
        issueDate: row.issueDate,
        currency: row.currency,
        grossCents: row.grossCents,
        errorCount: counts.errors,
        warningCount: counts.warnings,
      };
    });
    return { items };
  }

  // GET /companies/{companyId}/expenses/{expenseId}: the form of the expense, the pages of its file as images and what
  // is flagged. An expense of another company is not there: the same 404 as for one that does not exist.
  async get(user: AuthUser, companyId: string, id: string, apiOrigin: string): Promise<Expense> {
    return this.view(await this.readWhole(user, companyId, id), apiOrigin);
  }

  // The expense `id` with everything its rule looks at: also the rate of the ECB it still misses, and, when its
  // document names another company as the recipient, the other companies of the person, so the rule says whether it
  // may be moved to one of them.
  private async readWhole(user: AuthUser, companyId: string, id: string): Promise<ExpenseRead> {
    const read = () =>
      this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
        const row = await repository.findExpense(tx, id);
        if (row === null) throw notFound();
        return { ...(await this.read(tx, row)), workspaceId: await companiesQueries.workspaceOf(tx) };
      });
    let expense = await read();
    if (await this.loadRates([expense.snapshot])) expense = await read();
    const { snapshot, workspaceId } = expense;
    const awaitsUnconfirmed = snapshot.status === 'awaiting_confirmation' && !snapshot.everConfirmed;
    if (!awaitsUnconfirmed || recipientOf(snapshot.fields) === null || workspaceId === null) return expense;
    // The one read across the companies of the workspace (ADR-0005): RLS gives the ones the person has an access to.
    const companies = await this.db.withWorkspaceReadTx({ userId: user.id, workspaceId }, (tx) => companiesQueries.partiesInWorkspace(tx, workspaceId));
    return { ...expense, snapshot: { ...snapshot, otherCompanies: companies.filter((company) => company.id !== companyId) } };
  }

  // The rates of the ECB the expenses in another currency that await a confirmation still miss are loaded, outside a
  // transaction (FxService.refresh: it never fails and never waits long); whether anything was asked, so the caller
  // reads again. An expense whose rate is still missing after it says so with an error.
  private async loadRates(snapshots: readonly ExpenseSnapshot[]): Promise<boolean> {
    let asked = false;
    for (const { status, fields, rate } of snapshots) {
      const date = rateDateOf(fields);
      if (status !== 'awaiting_confirmation' || fields.currency === null || fields.currency === EURO || rate !== null || date === null) continue;
      await this.rates.refresh(fields.currency, date);
      asked = true;
    }
    return asked;
  }

  // POST /companies/{companyId}/expenses/{expenseId}/confirmation: „Потвърди“, with the version the client read. The
  // rule of the expense decides: only with no error. In one transaction the supplier becomes a counterparty of the
  // company, or is linked to the one it is already, and the expense is confirmed with the snapshot of its sides and its
  // sums in euro.
  async confirm(user: AuthUser, companyId: string, id: string, input: ConfirmExpense, apiOrigin: string): Promise<Expense> {
    // The rate is loaded before the transaction, which holds the row of the expense.
    await this.get(user, companyId, id, apiOrigin);
    const at = this.clock.now();
    const conflict = await this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const row = await repository.findExpense(tx, id, true);
      if (row === null) throw notFound();
      const read = await this.read(tx, row);
      if (row.version !== input.version) return read;
      const answer: ExpenseRefusal | ExpenseConfirmed = decideExpense(read.snapshot, { type: 'confirm' });
      if (!answer.ok) throw refused(answer);
      const { supplier } = answer;
      // With no error the supplier has its name.
      const counterpartyId = answer.counterpartyId ?? (await this.counterparties.addSupplier(tx, { ...supplier, name: supplier.name ?? '' }, at));
      return (await repository.confirmExpense(tx, id, input.version, { ...answer, counterpartyId }, at)) ? null : read;
    });
    if (conflict !== null) {
      throw new AppError({ code: 'VERSION_CONFLICT', status: 409, message: EXPENSE_VERSION_CONFLICT_MESSAGE, details: { current: await this.view(conflict, apiOrigin) } });
    }
    return this.get(user, companyId, id, apiOrigin);
  }

  // GET /companies/{companyId}/expenses: a page of the table „Потвърдени“, the confirmed and the rejected expenses from
  // the newest date down, and the sum of what was confirmed in each of its months, in euro, of the whole month and not
  // of the rows of the page. A rejected expense is a row and is in no sum.
  async confirmed(user: AuthUser, companyId: string, query: { readonly cursor?: string | undefined }, pageSize = CONFIRMED_EXPENSES_PAGE_SIZE): Promise<ConfirmedExpenses> {
    const after = positionOfCursor(query.cursor);
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const read = await repository.listConfirmedExpenses(tx, { after, limit: pageSize + 1 });
      const rows = expenseTableRows(read.slice(0, pageSize));
      const last = rows.at(-1)?.document;
      const months = [...new Set(rows.map((row) => row.month))];
      const sums = await repository.sumConfirmedByMonth(tx, months);
      const names = new Map((await filesQueries.list(tx, [...new Set(rows.map((row) => row.document.fileId))])).map((file) => [file.id, file.originalName]));
      return {
        items: rows.map(({ document, month, grossCents, grossEurCents }) => ({
          id: document.id,
          kind: document.kind,
          status: document.status,
          month,
          number: document.number,
          issueDate: document.issueDate,
          supplierName: document.supplierName,
          fileName: names.get(document.fileId) ?? '',
          currency: document.currency,
          grossCents,
          // A rejected expense is in no sum, so it has none in euro to show.
          grossEurCents: document.status === 'confirmed' ? grossEurCents : null,
          rejection: document.rejectReason === null ? null : { reason: document.rejectReason, text: document.rejectReasonText },
        })),
        nextCursor: read.length > pageSize && last !== undefined ? `${last.tableDate}_${last.id}` : null,
        months: months.map((month) => ({ month, confirmedEurCents: confirmedEurCents(sums.filter((sum) => sum.month === month)) })),
      };
    });
  }

  // PATCH /companies/{companyId}/expenses/{expenseId}: the whole form as it is typed, with the version the client read.
  // The rule of the expense decides; the sums are kept as typed. After a change of the ЕИК, the VAT number or the
  // country of the supplier the check of the supplier runs again, after the transaction: VIES is a network call.
  async update(user: AuthUser, companyId: string, id: string, input: UpdateExpense, apiOrigin: string): Promise<Expense> {
    const { version, lines, ...rest } = input;
    const fields: ExpenseFields = { ...rest, lines: lines.map((line) => ({ treatmentId: line.vatTreatmentId, netCents: line.netCents, vatCents: line.vatCents })) };
    const changed = await this.change(user, companyId, id, version, { type: 'change', fields }, apiOrigin);
    if (changed.supplierChanged) await this.checkSupplier(user, companyId, id);
    return this.get(user, companyId, id, apiOrigin);
  }

  // POST /companies/{companyId}/expenses/{expenseId}/dismissals: „Вярно е“ on a warning. It is kept in the expense, so
  // the warning does not come back at the next read.
  async dismiss(user: AuthUser, companyId: string, id: string, input: DismissExpenseProblem, apiOrigin: string): Promise<Expense> {
    await this.change(user, companyId, id, input.version, { type: 'dismiss', problemId: input.problemId }, apiOrigin);
    return this.get(user, companyId, id, apiOrigin);
  }

  // The check of the supplier of an expense (the spec „Проверката на доставчика“): VIES is asked for the ЕИК of a
  // Bulgarian supplier or the VAT number of one from the EU, outside a transaction, and its answer is kept on the
  // expense with the numbers it was for. Whether the supplier is a counterparty already is read at every read. Nothing
  // is written into the counterparties (ADR-0004): a new one is made at the confirmation.
  async checkSupplier(user: AuthUser, companyId: string, id: string): Promise<void> {
    await this.checkSupplierIn((work) => this.db.withCompanyTx({ userId: user.id, companyId }, work), id);
  }

  private async checkSupplierIn(run: CompanyRun, id: string): Promise<void> {
    const fields = await run(async (tx) => {
      const row = await repository.findExpense(tx, id);
      return row === null || row.status !== 'awaiting_confirmation' ? null : fieldsOf(row, []);
    });
    if (fields === null) return;
    const check = await this.supplierCheckOf(fields);
    await run((tx) => repository.saveSupplierCheck(tx, id, check));
  }

  // What VIES says of the supplier of `fields`, asked outside a transaction.
  private async supplierCheckOf(fields: ExpenseFields): Promise<SupplierCheck> {
    const question = viesQuestion(fields);
    const answer = question === null ? null : question.kind === 'bg-eik' ? await this.vies.lookupBg(question.eik) : await this.vies.lookup(question.vatNumber);
    return answer === null ? { status: 'skipped', ...supplierIdentity(fields) } : { status: answer.status, ...supplierIdentity(fields), ...(answer.status === 'found' ? { name: answer.name } : {}) };
  }

  // What VIES says of each supplier a scan read, by the numbers it was asked for: asked before the scan is written, so
  // the expense never awaits a confirmation without the answer, and the block of „За проверка“ counts what its drawer
  // lists. A supplier VIES failed for is left out: it is checked after the scan is written.
  private async supplierChecksOf(expenses: readonly ScannedExpense[]): Promise<Map<string, SupplierCheck>> {
    const checks = new Map<string, SupplierCheck>();
    for (const scanned of expenses) {
      const key = JSON.stringify(supplierIdentity(scanned.fields));
      if (checks.has(key)) continue;
      try {
        checks.set(key, await this.supplierCheckOf(scanned.fields));
      } catch (error) {
        jobLog.warn({ event: 'expense.supplier-check-failed', error: safeErrorText(error) });
      }
    }
    return checks;
  }

  // POST /companies/{companyId}/expenses/{expenseId}/rescan: „Сканирай наново“. The expense is being scanned again and
  // its scan is sent, in one transaction. The new scan takes the place of the values of an expense that awaits a
  // confirmation; of a confirmed one it will replace nothing (the rule says which, and the expense remembers it).
  async rescan(user: AuthUser, companyId: string, id: string, input: RescanExpense, apiOrigin: string): Promise<Expense> {
    return this.act(user, companyId, id, input.version, apiOrigin, async (tx, read, at) => {
      const answer = decideExpense(read.snapshot, { type: 'rescan' });
      if (!answer.ok) throw refused(answer);
      if (!(await repository.startRescan(tx, id, input.version, answer.compare, at))) return false;
      await this.jobs.enqueueExpenseScan(tx, id);
      return true;
    });
  }

  // POST /companies/{companyId}/expenses/{expenseId}/rejection: „Отхвърли“, with the reason. The expense stays, as a
  // row of the table with its reason, and is in no sum.
  async reject(user: AuthUser, companyId: string, id: string, input: RejectExpense, apiOrigin: string): Promise<Expense> {
    return this.act(user, companyId, id, input.version, apiOrigin, (tx, read, at) => {
      const answer = decideExpense(read.snapshot, { type: 'reject', reason: input.reason, text: input.text ?? null });
      if (!answer.ok) throw refused(answer);
      return repository.rejectExpense(tx, id, input.version, answer, at);
    });
  }

  // POST /companies/{companyId}/expenses/{expenseId}/reopening: „Върни за проверка“ on a rejected expense and „Поправи“
  // on a confirmed one. It awaits a confirmation again with every value it has; nothing of it is worked out anew.
  async reopen(user: AuthUser, companyId: string, id: string, input: ExpenseVersion, apiOrigin: string): Promise<Expense> {
    return this.act(user, companyId, id, input.version, apiOrigin, (tx, read, at) => {
      const answer = decideExpense(read.snapshot, { type: 'reopen' });
      if (!answer.ok) throw refused(answer);
      return repository.reopenExpense(tx, id, input.version, at);
    });
  }

  // One action on the expense `id` that changes its status, in one transaction: the row is held, the version is the one
  // the client read (else 409 with the expense as it is now), and `work` asks the rule and writes its answer (false:
  // the expense was another one by then). Answers with the expense as it is after it.
  private async act(
    user: AuthUser,
    companyId: string,
    id: string,
    version: number,
    apiOrigin: string,
    work: (tx: CompanyTx, read: ExpenseRead, at: Date) => Promise<boolean>,
  ): Promise<Expense> {
    const at = this.clock.now();
    const conflict = await this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const row = await repository.findExpense(tx, id, true);
      if (row === null) throw notFound();
      const read = await this.read(tx, row);
      if (row.version !== version) return read;
      return (await work(tx, read, at)) ? null : read;
    });
    if (conflict !== null) {
      throw new AppError({ code: 'VERSION_CONFLICT', status: 409, message: EXPENSE_VERSION_CONFLICT_MESSAGE, details: { current: await this.view(conflict, apiOrigin) } });
    }
    return this.get(user, companyId, id, apiOrigin);
  }

  // DELETE /companies/{companyId}/expenses/{expenseId}: „Изтрий“, only of an expense that was never confirmed (the rule
  // decides, and the database refuses it too). Its file goes with it when no other expense is of the same file: the
  // foreign keys decide that, after the expense is gone.
  async delete(user: AuthUser, companyId: string, id: string): Promise<void> {
    const fileId = await this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const row = await repository.findExpense(tx, id, true);
      if (row === null) throw notFound();
      const answer = decideExpense((await this.read(tx, row)).snapshot, { type: 'delete' });
      if (!answer.ok) throw refused(answer);
      if ((await repository.takeExpense(tx, id)) === null) throw notFound();
      return row.fileId;
    });
    await this.files.deleteIfUnused(user, companyId, fileId);
  }

  // POST /companies/{companyId}/expenses/{expenseId}/move: „Премести във …“. The expense, its lines by rate, its file
  // and the images of its own pages leave this company and are in the company its document names as the recipient,
  // where the expense awaits a confirmation. Of a file with several documents only the pages of the moved one get
  // their images there, so a scan again there reads that document alone and adds no expense for the others, which
  // stay here with the file. A company that has the same file already keeps no second one: the expense is of that file. One transaction on the two companies (Database.withCompanyMoveTx): the expense is
  // never in both. The rule decides from the companies the person has an access to, and the database refuses a company
  // without an access once more. The bytes are read before the transaction and written in it under the path of the
  // other company; the file left here goes after it, unless another expense is of it.
  async move(user: AuthUser, companyId: string, id: string, input: MoveExpense, apiOrigin: string): Promise<{ companyId: string; expenseId: string }> {
    const before = await this.readWhole(user, companyId, id);
    const { otherCompanies } = before.snapshot;
    const moved = (): AppError => new AppError({ code: 'EXPENSE_NOT_MOVED', status: 409, message: EXPENSE_NOT_MOVED_MESSAGE });
    // A company the rule would refuse anyway: refused before any byte is read.
    if (before.row.version === input.version) {
      const early = decideExpense(before.snapshot, { type: 'move', companyId: input.companyId });
      if (!early.ok) throw refused(early);
    }
    const file = await this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const stored = await filesQueries.get(tx, before.row.fileId);
      if (stored === null) throw notFound();
      return { stored, pages: await this.files.pagesOf(tx, stored.id) };
    });
    const bytes = await this.files.contentOf(file.stored);
    const pages: PageToStore[] = [];
    for (const page of ownPages(before.row, file.pages)) {
      pages.push({ pageNumber: page.pageNumber, pageCount: page.pageCount, bytes: await this.files.contentOf(page.image), mime: page.image.mime, width: page.width, height: page.height });
    }

    const at = this.clock.now();
    const conflict = await this.db.withCompanyMoveTx(
      { userId: user.id, fromCompanyId: companyId, toCompanyId: input.companyId },
      async (tx) => {
        const row = await repository.findExpense(tx, id, true);
        if (row === null) throw notFound();
        const read = await this.read(tx, row);
        if (row.version !== input.version || row.fileId !== file.stored.id) return { conflict: read };
        const answer = decideExpense({ ...read.snapshot, otherCompanies }, { type: 'move', companyId: input.companyId });
        if (!answer.ok) throw refused(answer);
        const taken = await repository.takeExpense(tx, id);
        if (taken === null) throw notFound();
        return { taken };
      },
      async (tx, left) => {
        if ('conflict' in left) return left.conflict;
        const stored = await this.files.store(tx, { bytes, mime: file.stored.mime, originalName: file.stored.originalName });
        await this.files.storePages(tx, stored.id, pages);
        await repository.putExpense(tx, left.taken, stored.id, at);
        return null;
      },
      moved,
    );
    if (conflict !== null) {
      throw new AppError({ code: 'VERSION_CONFLICT', status: 409, message: EXPENSE_VERSION_CONFLICT_MESSAGE, details: { current: await this.view(conflict, apiOrigin) } });
    }
    await this.files.deleteIfUnused(user, companyId, file.stored.id);
    return { companyId: input.companyId, expenseId: id };
  }

  // One decision of the rule on the expense `id`, written in one transaction: the row is held, the version is the one
  // the client read (else 409 with the expense as it is now), the rule decides and its answer is written.
  private async change(user: AuthUser, companyId: string, id: string, version: number, action: Extract<ExpenseAction, { type: 'change' | 'dismiss' }>, apiOrigin: string): Promise<ExpenseChanged> {
    const at = this.clock.now();
    const outcome = await this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const row = await repository.findExpense(tx, id, true);
      if (row === null) throw notFound();
      const read = await this.read(tx, row);
      if (row.version !== version) return { conflict: read };
      const answer = decideExpense(read.snapshot, action);
      if (!answer.ok) throw refused(answer);
      const saved = await repository.updateExpense(tx, id, version, { ...answer, dropSupplierCheck: answer.supplierChanged }, at);
      if (!saved) return { conflict: read };
      if (action.type === 'change') {
        const lines = answer.fields.lines.map((line, place) => ({
          ...line,
          // In the order of the form: the ids of one save rise with the place of the line.
          id: uuidV7(at.getTime() + place),
          rateBp: read.snapshot.treatments.find((treatment) => treatment.id === line.treatmentId)?.rateBp ?? null,
        }));
        await repository.replaceRateLines(tx, id, lines, at, tx.userId);
      }
      return { answer };
    });
    if ('conflict' in outcome) {
      throw new AppError({ code: 'VERSION_CONFLICT', status: 409, message: EXPENSE_VERSION_CONFLICT_MESSAGE, details: { current: await this.view(outcome.conflict, apiOrigin) } });
    }
    return outcome.answer;
  }

  // What the rule of the expense looks at, for each of `rows`: its lines by rate, the versions of the treatments of an
  // expense with their days, the own company, the counterparty its supplier is, the other expenses with its supplier and number,
  // and the rate of the ECB of its currency.
  private async snapshotsOf(tx: CompanyTx, rows: readonly repository.ExpenseRow[]): Promise<ExpenseSnapshot[]> {
    if (rows.length === 0) return [];
    const today = sofiaDate(this.clock.now());
    const ids = rows.map((row) => row.id);
    const company = await companiesQueries.issuer(tx);
    if (company === null) throw new Error('documents: the company of the transaction is not there');
    const treatments = await documentsQueries.listExpenseTreatmentVersions(tx);
    const lines = await repository.findRateLines(tx, ids);
    const duplicates = await repository.findDuplicates(tx, ids);
    const counterparties = await counterpartiesQueries.forSuppliers(tx, rows.map((row) => ({ name: row.supplier?.name ?? null, eik: row.supplier?.eik ?? null, vatNumber: row.supplier?.vatNumber ?? null })));
    const snapshots: ExpenseSnapshot[] = [];
    for (const [at, row] of rows.entries()) {
      const fields = fieldsOf(row, lines.filter((line) => line.documentId === row.id));
      const counterparty = counterparties[at] ?? null;
      const rateDate = rateDateOf(fields);
      // A confirmed expense keeps its rate; one that waits takes the rate the ECB has for its date now.
      const rate =
        fields.currency === null || fields.currency === EURO
          ? null
          : row.status === 'confirmed'
            ? row.fxRate === null || row.fxRateDate === null
              ? null
              : { currency: fields.currency, date: row.fxRateDate, rate: row.fxRate, source: row.fxRateSource ?? 'ecb' }
            : rateDate === null
              ? null
              : await this.rates.rateOn(tx, fields.currency, rateDate);
      snapshots.push({
        status: row.status,
        everConfirmed: row.everConfirmed,
        comparing: row.status === 'scanning' && row.compareScan,
        // Read only for the one expense that is opened (readWhole): a list does not say where an expense may be moved.
        otherCompanies: [],
        fields,
        scanNotes: row.scanNotes,
        fieldSources: row.fieldSources,
        dismissed: row.dismissed,
        treatments,
        company: { name: company.name, eik: company.eik, vatNumber: company.vatNumber },
        supplierCheck: row.supplierCheck,
        counterparty,
        duplicates: duplicates.filter((duplicate) => duplicate.id === row.id).map((duplicate) => ({ id: duplicate.otherId })),
        rate,
        today,
      });
    }
    return snapshots;
  }

  // An expense as it is read in a transaction: its row, what the rule looks at, the name of its file and its pages.
  private async read(tx: CompanyTx, row: repository.ExpenseRow): Promise<ExpenseRead> {
    const [snapshot] = await this.snapshotsOf(tx, [row]);
    if (snapshot === undefined) throw new Error('documents: the expense has no snapshot');
    const file = await filesQueries.get(tx, row.fileId);
    return { row, snapshot, fileName: file?.originalName ?? '', pages: ownPages(row, await this.files.pagesOf(tx, row.fileId)) };
  }

  // The expense as the contract gives it. The addresses of the images are signed here, outside a transaction.
  private async view({ row, snapshot, fileName, pages }: ExpenseRead, apiOrigin: string): Promise<Expense> {
    const urls = await this.files.signedUrlsOf(pages.map((page) => page.image), apiOrigin);
    const { lines, ...fields } = snapshot.fields;
    const line = supplierLine(snapshot);
    const euro = expenseEuro(snapshot);
    const target = moveTargetOf(snapshot);
    return {
      id: row.id,
      version: row.version,
      status: row.status,
      everConfirmed: row.everConfirmed,
      rejection: row.status !== 'rejected' || row.rejectReason === null ? null : { reason: row.rejectReason, text: row.rejectReasonText },
      suggestedRejectReason: suggestedRejectReason(snapshot),
      moveTo: target === null ? null : { companyId: target.id, name: target.name },
      eikFromVatNumber: EIK_FIELDS.filter((field) => snapshot.fieldSources[field]?.fromVatNumber === true),
      fileName,
      uploadedAt: row.uploadedAt.toISOString(),
      ...fields,
      lines: lines.map((one) => ({ vatTreatmentId: one.treatmentId, netCents: one.netCents, vatCents: one.vatCents })),
      pages: pages.flatMap((page, at) => {
        const signed = urls[at];
        return signed === undefined ? [] : [{ pageNumber: page.pageNumber, image: { ...signed, width: page.width, height: page.height } }];
      }),
      places: expensePlaces(snapshot, pages),
      problems: decideExpense(snapshot, { type: 'problems' }).problems.map(({ options, values, ...problem }) => ({
        ...problem,
        fields: [...problem.fields],
        ...(options === undefined ? {} : { options: [...options] }),
        ...(values === undefined ? {} : { values: [...values] }),
      })),
      supplierCheck: row.status === 'scanning' || line === null ? null : { ...line, counterpartyId: snapshot.counterparty?.id ?? null },
      euro: euro === null || euro.rate === null || euro.rateDate === null ? null : { grossEurCents: euro.grossEurCents, rate: euro.rate, rateDate: euro.rateDate, fixed: euro.rateSource === 'fixed' },
    };
  }

  // The job of the queue documents.scan. An attempt that fails is tried again by the settings of the queue; after the
  // last one, or at once when the model refuses the file, the file is not lost: the expense awaits a confirmation as it
  // was (empty, at its first scan) with the note that the scan failed.
  async scan(data: ExpenseScanData, lastAttempt: boolean): Promise<void> {
    let written: readonly string[];
    try {
      written = await this.scanOnce(data);
    } catch (error) {
      if (!lastAttempt && !(error instanceof ScanRefusedError)) throw error;
      jobLog.warn({ event: 'expense.scan-failed', companyId: data.companyId, documentId: data.documentId, error: safeErrorText(error) });
      await this.finishUnscanned(data, 'failed');
      return;
    }
    // The check of the supplier of an expense VIES failed for before the scan was written. The scan is written already:
    // a VIES that fails here does not run it again, and the check comes at the next change of the supplier.
    for (const id of written) {
      try {
        await this.checkSupplierIn((work) => this.db.withSystemCompanyTx(data.companyId, work), id);
      } catch (error) {
        jobLog.warn({ event: 'expense.supplier-check-failed', companyId: data.companyId, documentId: id, error: safeErrorText(error) });
      }
    }
  }

  // One attempt: the images of the pages of the file (made once, kept as files, the same ones for the scan and for the
  // screen), then the scanner, then the result on the expense, written by the AI. An expense that is no longer being
  // scanned is left as it is, so a job that runs again does nothing. The storage and the scanner are asked outside a
  // transaction. Answers with the expenses the scan filled whose supplier VIES has not answered for yet.
  private async scanOnce({ companyId, documentId }: ExpenseScanData): Promise<string[]> {
    const today = sofiaDate(this.clock.now());
    const found = await this.db.withSystemCompanyTx(companyId, async (tx) => {
      const expense = await repository.findExpenseToScan(tx, documentId);
      if (expense === null || expense.status !== 'scanning') return null;
      const file = await filesQueries.get(tx, expense.fileId);
      const company = await companiesQueries.issuer(tx);
      if (file === null || company === null) throw new Error('documents.scan: the file or the company of the expense is not there');
      return { expense, file, company, kept: await this.files.pagesOf(tx, file.id), treatments: await documentsQueries.listExpenseTreatmentVersions(tx) };
    });
    if (found === null) return [];
    const { expense, file, kept, treatments } = found;
    const company = { name: found.company.name ?? '', eik: found.company.eik, vatNumber: found.company.vatNumber };

    let pages: ScanPage[];
    let pageCount: number;
    if (kept.length > 0) {
      // The images are the first pages of the file, or, of an expense that came from another company, only its own:
      // then nothing of what was given is cut.
      const whole = kept.every((page, at) => page.pageNumber === at + 1);
      pageCount = whole ? (kept[0]?.pageCount ?? kept.length) : kept.length;
      pages = [];
      for (const page of kept) {
        pages.push({ pageNumber: page.pageNumber, bytes: await this.files.contentOf(page.image), mime: page.image.mime, width: page.width, height: page.height });
      }
    } else {
      const images = await pageImagesOf({ bytes: await this.files.contentOf(file), mime: file.mime }, SCAN_MAX_PAGES);
      pageCount = images.pageCount;
      pages = [...images.pages];
      await this.db.withSystemCompanyTx(companyId, (tx) =>
        this.files.storePagesForJob(tx, file.id, images.pages.map((page) => ({ ...page, pageCount })), expense.createdBy),
      );
    }

    // Without a key for the AI nothing reads the file: the expense waits as it is, with the note that says so.
    if (this.scanner.off === true) {
      await this.finishUnscanned({ companyId, documentId }, 'off');
      return [];
    }

    const result = scanResultSchema.parse(await this.scanner.scan({ pages, pageCount, company, file: { sha256: file.sha256 } }));
    // VIES is asked for the suppliers of what the scan read, as an expense being scanned takes it: before the scan is
    // written, outside a transaction.
    const read = decideExpense(scanSnapshot(expense, today, company, treatments), {
      type: 'scanResult', documents: result.documents, pageCount, scannedPages: pages.length, pageNumbers: pages.map((page) => page.pageNumber), ownPages: expense.pageNumbers, takenPages: [],
    });
    const checks = await this.supplierChecksOf(read.ok && !('compared' in read) ? read.expenses : []);

    const at = this.clock.now();
    const written = await this.db.withAiCompanyTx(companyId, async (tx) => {
      await repository.lockFile(tx, file.id);
      const held = await repository.findExpenseToScan(tx, documentId, true);
      if (held === null || held.status !== 'scanning') return [];
      const blank = scanSnapshot(held, today, company, treatments);
      const snapshot = held.compareScan ? await this.comparingSnapshot(tx, blank, documentId) : blank;
      const answer = decideExpense(snapshot, {
        type: 'scanResult',
        documents: result.documents,
        pageCount,
        scannedPages: pages.length,
        pageNumbers: pages.map((page) => page.pageNumber),
        ownPages: held.pageNumbers,
        takenPages: await repository.findPagesOfOtherExpenses(tx, file.id, documentId),
      });
      if (!answer.ok) return [];
      // Of an expense that was confirmed nothing is replaced: only what the scan read otherwise is written, as warnings.
      const compared = 'compared' in answer;
      if (compared) await repository.writeComparison(tx, documentId, answer, at);
      const ids: { readonly id: string; readonly checked: boolean }[] = [];
      for (const [at0, scanned] of (compared ? answer.others : answer.expenses).entries()) {
        // The first is the expense that was scanned (written above when it is only compared); each other document of
        // the file is a new expense, of the upload of the file: its day and its person.
        const place = compared ? at0 + 1 : at0;
        const id = place === 0 ? documentId : uuidV7(at.getTime() + place);
        if (place > 0) await repository.insertExpenseOfScan(tx, { id, at, fileId: file.id, receivedDate: held.receivedDate, createdBy: held.createdBy });
        const check = checks.get(JSON.stringify(supplierIdentity(scanned.fields))) ?? null;
        await repository.writeScan(tx, id, scanned, check, at);
        const lines = scanned.fields.lines.map((line, lineAt) => ({
          ...line,
          id: uuidV7(at.getTime() + lineAt),
          rateBp: snapshot.treatments.find((treatment) => treatment.id === line.treatmentId)?.rateBp ?? null,
        }));
        await repository.replaceRateLines(tx, id, lines, at, held.createdBy);
        ids.push({ id, checked: check !== null });
      }
      return ids;
    });
    return written.filter((one) => !one.checked).map((one) => one.id);
  }

  // What the rule looks at of an expense scanned again after it was confirmed: also the values it was confirmed with,
  // which the scan is compared to and never replaces.
  private async comparingSnapshot(tx: AiCompanyTx, blank: ExpenseSnapshot, id: string): Promise<ExpenseSnapshot> {
    const row = await repository.findExpense(tx, id);
    if (row === null) throw new Error('documents.scan: the expense being compared is not there');
    return { ...blank, everConfirmed: true, comparing: true, fields: fieldsOf(row, await repository.findRateLines(tx, [id])), fieldSources: row.fieldSources };
  }

  // A file no scan read: the scan failed, or it is not on. The rule keeps what the expense holds and adds the note.
  private async finishUnscanned({ companyId, documentId }: ExpenseScanData, why: 'failed' | 'off'): Promise<void> {
    const at = this.clock.now();
    await this.db.withSystemCompanyTx(companyId, async (tx) => {
      const held = await repository.findExpenseToScan(tx, documentId, true);
      if (held === null) return;
      const answer = decideExpense(scanSnapshot(held, sofiaDate(at)), { type: 'notScanned', why });
      if (answer.ok) await repository.finishUnscanned(tx, documentId, answer.scanNotes, at);
    });
  }
}
