// What a person does with an expense besides confirming it, against a real database and without Claude: rejecting with
// a reason, returning, correcting, scanning a confirmed expense again, deleting and moving to another company. What is
// kept is read back: the confirmed values a scan again must not touch, the file that goes with its last expense, and
// the two companies of a move, each of which sees only its own. The world is the one of the prototype: „Фючър Екс ЕООД“
// and „Дими Консулт ООД“ of Yoan, the invoice of „Хотел Рила“ (238,20 €), and a company of another person.
import { randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import { Client } from 'pg';
import { type Expense, type UploadedExpense, createCompanySchema } from '@invoicely/shared';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import type { AuthUser } from '../../common/auth/index.ts';
import { Clock } from '../../common/clock/index.ts';
import { Database, runMigrations } from '../../common/db/index.ts';
import { AppError } from '../../common/errors/index.ts';
import { Jobs } from '../../common/jobs/index.ts';
import { type ViesAnswer, ViesClient } from '../../common/registry/index.ts';
import { CompaniesService } from '../companies/index.ts';
import { CounterpartiesService } from '../counterparties/index.ts';
import { FilesService } from '../files/index.ts';
import { FxService } from '../fx/index.ts';
import { WorkspacesService } from '../workspaces/index.ts';
import { type ExpenseScanner, type ScanInput, type ScanResult, type ScannedDocument, unreadDocument } from './expense-scanner.ts';
import * as repository from './expenses.repository.ts';
import { ExpensesService } from './expenses.service.ts';

const OWNER_URL = process.env['TEST_MIGRATIONS_DATABASE_URL'] ?? '';
const API_URL = process.env['TEST_DATABASE_URL'] ?? '';
const HAS_DATABASE = OWNER_URL !== '' && API_URL !== '';

// 17.12.2026 in Sofia.
class SetClock extends Clock {
  at = new Date('2026-12-17T10:00:00Z');
  override now(): Date {
    return this.at;
  }
}

class MemoryStorage {
  readonly configured = true;
  readonly kept = new Map<string, Uint8Array>();
  put(path: string, bytes: Uint8Array): Promise<void> {
    this.kept.set(path, bytes);
    return Promise.resolve();
  }
  signedUrl(path: string): Promise<string> {
    return Promise.resolve(`https://storage.test/${path}?signed`);
  }
  signedUrls(paths: readonly string[]): Promise<string[]> {
    return Promise.all(paths.map((path) => this.signedUrl(path)));
  }
  get(path: string): Promise<Uint8Array> {
    const bytes = this.kept.get(path);
    return bytes === undefined ? Promise.reject(new Error('No such file')) : Promise.resolve(bytes);
  }
  remove(paths: readonly string[]): Promise<void> {
    for (const path of paths) this.kept.delete(path);
    return Promise.resolve();
  }
}

// VIES of the test: it answers what the test set, and keeps what it was asked.
class FakeVies extends ViesClient {
  answer: ViesAnswer = { status: 'found', name: 'ХОТЕЛ РИЛА АД', address: null };
  asked: string[] = [];
  constructor() {
    super('http://127.0.0.1:9');
  }
  override lookupBg(eik: string): Promise<ViesAnswer> {
    this.asked.push(`BG${eik}`);
    return Promise.resolve(this.answer);
  }
  override lookup(vatNumber: string): Promise<ViesAnswer> {
    this.asked.push(vatNumber);
    return Promise.resolve(this.answer);
  }
}

// The scanner of the test: it says what the test told it to, and counts how many times it was asked.
class ScriptedScanner implements ExpenseScanner {
  reads: (input: ScanInput) => ScanResult = () => {
    throw new Error('The scanner of the test was told nothing');
  };
  asked = 0;
  scan(input: ScanInput): Promise<ScanResult> {
    this.asked += 1;
    try {
      return Promise.resolve(this.reads(input));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }
}

// The form of an expense as the drawer sends it back: what a person may change, with the version read.
function formOf(expense: Expense) {
  const { supplierName, supplierEik, supplierVatNumber, supplierCountry, supplierIban, supplierStreet, supplierStreetNumber, supplierCity, supplierPostalCode, supplierRegion, recipientName, recipientEik, recipientVatNumber, kind, number, issueDate, taxEventDate, receivedDate, dueDate, description, correctedNumber, correctedIssueDate, currency, lines, grossCents, version } = expense;
  return { supplierName, supplierEik, supplierVatNumber, supplierCountry, supplierIban, supplierStreet, supplierStreetNumber, supplierCity, supplierPostalCode, supplierRegion, recipientName, recipientEik, recipientVatNumber, kind, number, issueDate, taxEventDate, receivedDate, dueDate, description, correctedNumber, correctedIssueDate, currency, lines, grossCents, version };
}

const read = <Value>(value: Value) => ({ value, box: null, note: null });
const NONE = { value: null, box: null, note: null };
// „Хотел Рила“ as a scan reads it: the night at 9% and the dinner at 20%, 238,20 in all; the number with its place.
function hotelOf(pages: number[], more: Partial<ScannedDocument> = {}): ScannedDocument {
  return {
    ...unreadDocument(pages, ''),
    kind: read('invoice' as const),
    number: { value: '0000004512', box: { page: pages[0] ?? 1, x: 900, y: 120, width: 240, height: 36 }, note: null },
    issueDate: read('2026-12-10'),
    taxEventDate: read('2026-12-10'),
    supplier: { name: read('Хотел Рила АД'), eik: read('175074752'), vatNumber: read('BG175074752'), country: read('BG'), address: read('гр. Рила, ул. „Спортна“ 2'), street: read('ул. „Спортна“'), streetNumber: read('2'), city: read('Рила'), postalCode: NONE, region: NONE, iban: NONE },
    recipient: { name: read('Фючър Екс ЕООД'), eik: read('206450255'), vatNumber: read('BG206450255') },
    currency: read('EUR'),
    rateLines: [
      { treatment: read('expense_reduced_9'), netCents: read(18000), vatCents: read(1620) },
      { treatment: read('expense_standard_20'), netCents: read(3500), vatCents: read(700) },
    ],
    grossCents: read(23820),
    description: read('Хотел'),
    note: null,
    ...more,
  };
}

const YOAN: AuthUser = { id: randomUUID(), email: `yoan-${randomUUID()}@futurex.test`, sessionId: null, fullName: 'Йоан Димитров' };
const IVA: AuthUser = { id: randomUUID(), email: `iva-${randomUUID()}@nikolova.test`, sessionId: null, fullName: 'Ива Николова' };
const FUTURE_X = { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255', vatRegisteredFrom: '2026-09-01' };
const DIMI_CONSULT = { name: 'Дими Консулт ООД', eik: '131071587' };
const IVA_COMPANY = { name: 'Николова Одит ЕООД', eik: '175074752' };

function pdf(title: string, pages = 1): Promise<Uint8Array> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4' });
    const parts: Buffer[] = [];
    doc.on('data', (part: Buffer) => parts.push(part));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(parts))));
    for (let page = 1; page <= pages; page += 1) {
      if (page > 1) doc.addPage();
      doc.fontSize(30).text(`${title} ${page}/${pages}`, 72, 72);
    }
    doc.end();
  });
}

async function refusalOf(work: Promise<unknown>): Promise<{ code: string; status: number; message: string }> {
  try {
    await work;
  } catch (error) {
    if (error instanceof AppError) return { code: error.code, status: error.status, message: error.message };
    throw error;
  }
  throw new Error('The request was not refused');
}

describe.runIf(HAS_DATABASE)('what a person does with an expense besides confirming it', () => {
  let owner: Client;
  let api: Client;
  let db: Database;
  let jobs: Jobs;
  let files: FilesService;
  let storage: MemoryStorage;
  let ivaCompany: string;
  let expenses: ExpensesService;
  let scanner: ScriptedScanner;
  let vies: FakeVies;
  let futureX: string;
  let dimiConsult: string;
  const clock = new SetClock();
  const ORIGIN = 'http://api.test';

  const upload = async (title: string, pages = 1): Promise<string> =>
    ((await expenses.upload(YOAN, futureX, { bytes: await pdf(title, pages), originalName: `${title}.pdf` }, randomUUID())) as UploadedExpense).expenseId;
  const scan = (documentId: string, lastAttempt = false) => expenses.scan({ companyId: futureX, documentId }, lastAttempt);
  const get = (id: string): Promise<Expense> => expenses.get(YOAN, futureX, id, ORIGIN);
  const flagged = (expense: Expense) => expense.problems.map((p) => [p.severity, p.field, p.text]);
  const trail = async (id: string) =>
    (await owner.query("select action, actor_kind, actor_user_id::text as actor from app.audit_log where table_name = 'documents' and row_id = $1 order by at, id", [id])).rows as { action: string; actor_kind: string; actor: string | null }[];
  const expensesOfFile = async (id: string) =>
    (await owner.query('select d.id::text as id, d.status, d.page_numbers as pages from app.documents d where d.file_id = (select file_id from app.documents where id = $1) order by d.created_at, d.id', [id])).rows as { id: string; status: string; pages: number[] | null }[];

  beforeAll(async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('The checks against the database ask no network')));
    const failures: string[] = [];
    const migrated = await runMigrations(OWNER_URL, { log: () => undefined, warn: () => undefined, error: (message: string) => failures.push(message) });
    expect(failures).toEqual([]);
    expect(migrated).toBe(true);

    owner = new Client({ connectionString: OWNER_URL });
    await owner.connect();
    api = new Client({ connectionString: API_URL });
    await api.connect();
    db = new Database(API_URL, 4);
    jobs = new Jobs({ databaseUrl: API_URL, enabled: false }, db, clock);
    await jobs.start();
    storage = new MemoryStorage();
    files = new FilesService(db, clock, storage);
    vies = new FakeVies();
    scanner = new ScriptedScanner();
    expenses = new ExpensesService(db, clock, jobs, files, scanner, vies, new CounterpartiesService(db, clock, vies), new FxService(db, clock));

    const workspaces = new WorkspacesService(db, clock, 'http://localhost:5173');
    const companies = new CompaniesService(db, clock, workspaces, new ViesClient('http://127.0.0.1:9'), { exist: () => Promise.resolve(false) });
    const [workspace] = (await workspaces.me(YOAN)).workspaces;
    if (workspace === undefined) throw new Error('The first login made no workspace');
    await workspaces.me(IVA);
    const make = async (party: { name: string; eik: string; vatNumber?: string; vatRegisteredFrom?: string }): Promise<string> => {
      const body = createCompanySchema.parse({ ...party, startDate: '2026-09-01' });
      const input = { ...body, vatNumber: body.vatNumber ?? null, vatRegisteredFrom: body.vatRegisteredFrom ?? null, street: body.street ?? null, streetNo: body.streetNo ?? null, city: body.city ?? null, postalCode: body.postalCode ?? null, region: null, phone: null, email: null, registeredOn: null };
      return ((await companies.create(YOAN, workspace.id, input, randomUUID())) as { id: string }).id;
    };
    futureX = await make(FUTURE_X);
    dimiConsult = await make(DIMI_CONSULT);
    // A company of another person, in her own workspace: Yoan has no access to it.
    const [hers] = (await workspaces.me(IVA)).workspaces;
    if (hers === undefined) throw new Error('The first login made no workspace');
    const body = createCompanySchema.parse({ ...IVA_COMPANY, startDate: '2026-09-01' });
    ivaCompany = ((await companies.create(IVA, hers.id, { ...body, vatNumber: null, vatRegisteredFrom: null, street: null, streetNo: null, city: null, postalCode: null, region: null, phone: null, email: null, registeredOn: null }, randomUUID())) as { id: string }).id;
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await jobs?.stop();
    await db?.onModuleDestroy();
    await api?.end();
    await owner?.end();
  });


  // The hotel uploaded, scanned and read: an expense that awaits a confirmation with nothing flagged. Each has its own
  // number, so none is a duplicate of another, and each is uploaded a minute after the one before it.
  let made = 0;
  const hotel = async (more: Partial<ScannedDocument> = {}): Promise<Expense> => {
    made += 1;
    clock.at = new Date(clock.at.getTime() + 60_000);
    const id = await upload(`Хотел ${made}`);
    scanner.reads = () => ({ documents: [hotelOf([1], { number: read(String(4600 + made).padStart(10, '0')), ...more })] });
    await scan(id);
    return get(id);
  };
  const confirmed = async (): Promise<Expense> => {
    const waiting = await hotel();
    return expenses.confirm(YOAN, futureX, waiting.id, { version: waiting.version }, ORIGIN);
  };
  const kept = async (id: string): Promise<Record<string, unknown>> => ((await owner.query('select to_jsonb(d) as row from app.documents d where d.id = $1', [id])).rows[0]?.row ?? {}) as Record<string, unknown>;
  const linesOf = async (id: string) =>
    (await owner.query('select company_id::text as company, net_cents::int as net, vat_cents::int as vat, net_eur_cents::int as "netEur", vat_eur_cents::int as "vatEur" from app.document_vat_totals where document_id = $1 order by id', [id])).rows as { company: string; net: number; vat: number; netEur: number | null; vatEur: number | null }[];
  const table = (companyId = futureX) => expenses.confirmed(YOAN, companyId, {});
  const decemberSum = async (): Promise<number> => (await table()).months.find((month) => month.month === '2026-12')?.confirmedEurCents ?? 0;
  const filesOf = async (companyId: string): Promise<number> => Number((await owner.query('select count(*) as n from app.files where company_id = $1', [companyId])).rows[0].n);
  const stored = (companyId: string): string[] => [...storage.kept.keys()].filter((path) => path.startsWith(`${companyId}/`)).sort();
  const NONE = { value: null, box: null, note: null };
  const DIMI = { name: read('Дими Консулт ООД'), eik: read('131071587'), vatNumber: NONE };

  test('a rejection needs a reason, and „друго“ its text; the rejected expense is a row of the table with its reason and is in no sum; returned, it waits with the same values', async () => {
    const start = await decemberSum();
    const sure = await confirmed();
    const waiting = await hotel();
    const before = formOf(waiting);
    expect(waiting.suggestedRejectReason).toBeNull();

    expect(await refusalOf(expenses.reject(YOAN, futureX, waiting.id, { version: waiting.version, reason: 'other', text: '  ' }, ORIGIN))).toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
    expect(await refusalOf(expenses.reject(YOAN, futureX, waiting.id, { version: waiting.version - 1, reason: 'duplicate' }, ORIGIN))).toMatchObject({ code: 'VERSION_CONFLICT' });
    expect((await get(waiting.id)).status).toBe('awaiting_confirmation');

    const rejected = await expenses.reject(YOAN, futureX, waiting.id, { version: waiting.version, reason: 'other', text: 'Платена е от управителя лично' }, ORIGIN);
    expect([rejected.status, rejected.rejection]).toEqual(['rejected', { reason: 'other', text: 'Платена е от управителя лично' }]);
    expect((await expenses.pending(YOAN, futureX, ORIGIN)).items.map((item) => item.id)).not.toContain(waiting.id);

    // In the table: the confirmed hotel 238,20 € and the rejected one, in the same month; only the confirmed one is in
    // the sum of the month.
    const listed = await table();
    expect(listed.items.filter((row) => [sure.id, waiting.id].includes(row.id)).map((row) => [row.id, row.status, row.month, row.grossCents, row.rejection])).toEqual([
      [waiting.id, 'rejected', '2026-12', 23820, { reason: 'other', text: 'Платена е от управителя лично' }],
      [sure.id, 'confirmed', '2026-12', 23820, null],
    ]);
    expect(await decemberSum()).toBe(start + 23820);

    // A rejected expense is not confirmed and not rejected again; it is returned for a check.
    expect(await refusalOf(expenses.reject(YOAN, futureX, waiting.id, { version: rejected.version, reason: 'duplicate' }, ORIGIN))).toMatchObject({ code: 'EXPENSE_NOT_AWAITING_CONFIRMATION' });
    expect(await refusalOf(expenses.confirm(YOAN, futureX, waiting.id, { version: rejected.version }, ORIGIN))).toMatchObject({ code: 'EXPENSE_NOT_AWAITING_CONFIRMATION' });
    const back = await expenses.reopen(YOAN, futureX, waiting.id, { version: rejected.version }, ORIGIN);
    expect([back.status, back.rejection, back.everConfirmed]).toEqual(['awaiting_confirmation', null, false]);
    expect({ ...formOf(back), version: 0 }).toEqual({ ...before, version: 0 });
    expect((await table()).items.map((row) => row.id)).not.toContain(waiting.id);
    // An expense that waits is not returned once more.
    expect(await refusalOf(expenses.reopen(YOAN, futureX, waiting.id, { version: back.version }, ORIGIN))).toMatchObject({ code: 'EXPENSE_NOT_REOPENED', status: 409 });
    // Another company does none of it.
    expect(await refusalOf(expenses.reject(YOAN, dimiConsult, waiting.id, { version: back.version, reason: 'duplicate' }, ORIGIN))).toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });

  test('the reason is offered first for a duplicate, for another recipient and for a document that is not an invoice; a rejected receipt nothing was read of stands by the day it was received', async () => {
    const first = await hotel({ number: read('0000007001') });
    const second = await hotel({ number: read('0000007001') });
    expect([first.suggestedRejectReason, second.suggestedRejectReason]).toEqual([null, 'duplicate']);
    expect((await hotel({ recipient: { name: read('Чужда фирма ООД'), eik: read('200000002'), vatNumber: NONE } })).suggestedRejectReason).toBe('not_ours');

    const id = await upload('Касова бележка');
    scanner.reads = () => ({ documents: [{ ...unreadDocument([1], ''), notInvoice: 'касова бележка' }] });
    await scan(id);
    const receipt = await get(id);
    expect(receipt.suggestedRejectReason).toBe('not_invoice');
    const rejected = await expenses.reject(YOAN, futureX, id, { version: receipt.version, reason: 'not_invoice', text: 'текст, който не се пази' }, ORIGIN);
    expect(rejected.rejection).toEqual({ reason: 'not_invoice', text: null });
    // No number, no date of issue and no sum: the row is under the month it was received in, with its file named.
    expect((await table()).items.find((row) => row.id === id)).toMatchObject({ status: 'rejected', month: '2026-12', number: null, issueDate: null, grossCents: null, fileName: 'Касова бележка.pdf' });
  });

  test('„Поправи“ returns a confirmed expense to the check with the same values; it leaves the sum of its month until it is confirmed again, and it is never deleted or moved', async () => {
    const start = await decemberSum();
    const sure = await confirmed();
    expect(await decemberSum()).toBe(start + 23820);
    const lines = await linesOf(sure.id);
    // 180,00 + 16,20 at 9% and 35,00 + 7,00 at 20%, in euro as they are.
    expect(lines.map((line) => [line.net, line.vat, line.netEur, line.vatEur])).toEqual([[18000, 1620, 18000, 1620], [3500, 700, 3500, 700]]);

    const fixed = await expenses.reopen(YOAN, futureX, sure.id, { version: sure.version }, ORIGIN);
    expect([fixed.status, fixed.everConfirmed]).toEqual(['awaiting_confirmation', true]);
    expect({ ...formOf(fixed), version: 0 }).toEqual({ ...formOf(sure), version: 0 });
    expect(await linesOf(sure.id)).toEqual(lines);
    expect(await decemberSum()).toBe(start);
    expect((await expenses.pending(YOAN, futureX, ORIGIN)).items.map((item) => item.id)).toContain(sure.id);

    // It was confirmed once: not deleted, here or by the database itself, and not moved, even with another recipient.
    expect(await refusalOf(expenses.delete(YOAN, futureX, sure.id))).toEqual({ code: 'EXPENSE_WAS_CONFIRMED', status: 409, message: 'Разход, който е бил потвърден, не се изтрива. Поправи го или го отхвърли.' });
    await expect(owner.query('delete from app.documents where id = $1', [sure.id])).rejects.toThrow('an expense that was confirmed is never deleted');
    await expect(owner.query('update app.documents set ever_confirmed = false where id = $1', [sure.id])).rejects.toThrow('an expense that was confirmed stays one');
    await owner.query("update app.documents set issuer_snapshot = $2::jsonb where id = $1", [sure.id, JSON.stringify({ name: 'Дими Консулт ООД', eik: '131071587', vatNumber: null })]);
    const foreign = await get(sure.id);
    expect(foreign.moveTo).toBeNull();
    expect(await refusalOf(expenses.move(YOAN, futureX, sure.id, { version: foreign.version, companyId: dimiConsult }, ORIGIN))).toMatchObject({ code: 'EXPENSE_WAS_CONFIRMED', status: 409 });
    await owner.query("update app.documents set issuer_snapshot = $2::jsonb where id = $1", [sure.id, JSON.stringify({ name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255' })]);

    // Rejected, it still is not deleted; returned and confirmed again, it is in the sum again.
    const rejected = await expenses.reject(YOAN, futureX, sure.id, { version: foreign.version, reason: 'duplicate' }, ORIGIN);
    expect(await refusalOf(expenses.delete(YOAN, futureX, sure.id))).toMatchObject({ code: 'EXPENSE_WAS_CONFIRMED' });
    const back = await expenses.reopen(YOAN, futureX, sure.id, { version: rejected.version }, ORIGIN);
    const again = await expenses.confirm(YOAN, futureX, sure.id, { version: back.version }, ORIGIN);
    expect(again.status).toBe('confirmed');
    expect(await decemberSum()).toBe(start + 23820);
  });

  test('„Сканирай наново“ on a confirmed expense writes none of its values: it waits as it was confirmed, with a warning and the two values on each field the new scan read otherwise', async () => {
    const sure = await confirmed();
    const number = sure.number ?? '';
    const before = await kept(sure.id);
    const lines = await linesOf(sure.id);

    const scanning = await expenses.rescan(YOAN, futureX, sure.id, { version: sure.version }, ORIGIN);
    expect(scanning.status).toBe('scanning');
    // The new scan reads another number, a total of 239,40 for 238,20, a dinner of 36,00 + 7,20 and a due date.
    scanner.reads = () => ({
      documents: [
        hotelOf([1], {
          number: read('0000009999'),
          dueDate: read('2026-12-24'),
          grossCents: read(23940),
          rateLines: [
            { treatment: read('expense_reduced_9'), netCents: read(18000), vatCents: read(1620) },
            { treatment: read('expense_standard_20'), netCents: read(3600), vatCents: read(720) },
          ],
        }),
      ],
    });
    await scan(sure.id);

    // Every column of the expense but its status, its notes and what the scan read is as it was confirmed: the number,
    // the dates, the sums, the sums in euro, the snapshot of its sides, its counterparty. Its lines by rate too.
    const untouched = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([column]) => !['status', 'version', 'updated_at', 'scan_notes', 'field_sources'].includes(column)));
    const after = await kept(sure.id);
    expect(untouched(after)).toEqual(untouched(before));
    expect([after['status'], after['ever_confirmed'], after['compare_scan'], after['number'], after['gross_cents'], after['gross_eur_cents']]).toEqual(['awaiting_confirmation', true, false, number, 23820, 23820]);
    expect(await linesOf(sure.id)).toEqual(lines);
    expect((await trail(sure.id)).at(-1)).toMatchObject({ action: 'update', actor_kind: 'ai' });

    const waiting = await get(sure.id);
    expect(waiting.problems.map((p) => [p.severity, p.field, p.options, p.values])).toEqual([
      ['warning', 'number', [number, '0000009999'], [number, '0000009999']],
      ['warning', 'dueDate', ['24.12.2026'], ['2026-12-24']],
      ['warning', 'gross', ['238,20 €', '239,40 €'], ['23820', '23940']],
      ['warning', 'line-1-net', ['35,00 €', '36,00 €'], ['3500', '3600']],
      ['warning', 'line-1-vat', ['7,00 €', '7,20 €'], ['700', '720']],
    ]);
    expect(waiting.problems[0]?.text).toBe(`Новото сканиране прочете „0000009999“, а в разхода е „${number}“. Избери едната.`);

    // The person takes the new number: its warning goes, the others wait. The old total is kept with „Вярно е“.
    const picked = await expenses.update(YOAN, futureX, sure.id, { ...formOf(waiting), number: '0000009999' }, ORIGIN);
    expect(picked.problems.map((p) => p.field)).toEqual(['dueDate', 'gross', 'line-1-net', 'line-1-vat']);
    const gross = picked.problems.find((p) => p.field === 'gross');
    const dismissed = await expenses.dismiss(YOAN, futureX, sure.id, { version: picked.version, problemId: gross?.id ?? '' }, ORIGIN);
    expect(dismissed.problems.map((p) => p.field)).toEqual(['dueDate', 'line-1-net', 'line-1-vat']);
    const again = await expenses.confirm(YOAN, futureX, sure.id, { version: dismissed.version }, ORIGIN);
    expect([again.status, again.number, again.grossCents, again.dueDate]).toEqual(['confirmed', '0000009999', 23820, null]);

    // A scan again that fails changes nothing either: the expense waits as it was, with the note.
    await expenses.rescan(YOAN, futureX, sure.id, { version: again.version }, ORIGIN);
    scanner.reads = () => {
      throw new Error('timeout');
    };
    await scan(sure.id, true);
    const failed = await kept(sure.id);
    expect([failed['status'], failed['compare_scan'], failed['number'], failed['gross_cents']]).toEqual(['awaiting_confirmation', false, '0000009999', 23820]);
    expect((await get(sure.id)).problems.map((p) => p.text)).toContain('Сканирането не успя. Сканирай наново или попълни на ръка.');
    // A rejected expense is not scanned again.
    const now = await get(sure.id);
    const rejected = await expenses.reject(YOAN, futureX, sure.id, { version: now.version, reason: 'duplicate' }, ORIGIN);
    expect(await refusalOf(expenses.rescan(YOAN, futureX, sure.id, { version: rejected.version }, ORIGIN))).toMatchObject({ code: 'EXPENSE_NOT_AWAITING_CONFIRMATION' });
  });

  test('the AI changes only an expense that is being scanned or awaits a confirmation: the sums by rate of a sale and a confirmed expense are out of its reach, in the database', async () => {
    const sure = await confirmed();
    // A draft of a sale of the company with one sum by rate: 100,00 + 20,00.
    const sale = randomUUID();
    await owner.query(
      `insert into app.documents (id, created_at, created_by, updated_at, company_id, direction, kind, status, source, totals_source, number, net_cents, vat_cents, gross_cents)
       values ($1, now(), $2, now(), $3, 'sale', 'invoice', 'draft', 'issued', 'lines', '9999999990', 10000, 2000, 12000)`,
      [sale, YOAN.id, futureX],
    );
    await owner.query(
      `insert into app.document_vat_totals (id, created_at, created_by, company_id, document_id, vat_treatment_id, rate_bp, net_cents, vat_cents, net_eur_cents, vat_eur_cents)
       select $1, now(), $2, $3, $4, vat_treatment_id, 2000, 10000, 2000, 10000, 2000 from app.document_vat_totals where document_id = $5 limit 1`,
      [randomUUID(), YOAN.id, futureX, sale, sure.id],
    );
    const sums = async (id: string) => (await owner.query('select net_cents::int as net from app.document_vat_totals where document_id = $1 order by id', [id])).rows.map((row: { net: number }) => row.net);
    const before = { sale: await sums(sale), sure: await sums(sure.id) };

    await api.query('begin');
    await api.query("select set_config('app.user_id', '', true), set_config('app.company_id', $1, true), set_config('app.actor_kind', 'ai', true)", [futureX]);
    for (const id of [sale, sure.id]) {
      expect((await api.query('select 1 from app.document_vat_totals where document_id = $1', [id])).rowCount).toBe(0);
      expect((await api.query('update app.document_vat_totals set net_cents = 1 where document_id = $1', [id])).rowCount).toBe(0);
      expect((await api.query('delete from app.document_vat_totals where document_id = $1', [id])).rowCount).toBe(0);
    }
    // The confirmed expense itself is not changed by the AI either.
    expect((await api.query("update app.documents set description = 'AI' where id = $1", [sure.id])).rowCount).toBe(0);
    await api.query('savepoint before_insert');
    const insert = api.query(
      `insert into app.document_vat_totals (id, created_at, created_by, company_id, document_id, vat_treatment_id, rate_bp, net_cents, vat_cents, net_eur_cents, vat_eur_cents)
       select $1, now(), $2, $3, $4, id, 900, 1, 1, 1, 1 from app.vat_treatments where code = 'expense_reduced_9' limit 1`,
      [randomUUID(), YOAN.id, futureX, sale],
    );
    await expect(insert).rejects.toThrow('row-level security');
    await api.query('rollback');
    expect({ sale: await sums(sale), sure: await sums(sure.id) }).toEqual(before);
    expect((await get(sure.id)).description).toBe(sure.description);
    await owner.query('delete from app.document_vat_totals where document_id = $1', [sale]);
    await owner.query('delete from app.documents where id = $1', [sale]);
  });

  test('an expense that was never confirmed is deleted, and its file with the images of its pages goes with it, unless another expense is of the same file', async () => {
    const rowsBefore = await filesOf(futureX);
    const pathsBefore = stored(futureX);
    const one = await hotel();
    // The file and the image of its one page.
    expect([await filesOf(futureX), stored(futureX).length]).toEqual([rowsBefore + 2, pathsBefore.length + 2]);
    // Another company, and a person without an access, delete nothing.
    expect(await refusalOf(expenses.delete(YOAN, dimiConsult, one.id))).toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect(await refusalOf(expenses.delete(IVA, futureX, one.id))).toMatchObject({ code: 'NOT_FOUND', status: 404 });
    await expenses.delete(YOAN, futureX, one.id);
    expect(await refusalOf(get(one.id))).toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect((await linesOf(one.id)).length).toBe(0);
    expect([await filesOf(futureX), stored(futureX)]).toEqual([rowsBefore, pathsBefore]);
    expect((await trail(one.id)).at(-1)).toMatchObject({ action: 'delete', actor_kind: 'user', actor: YOAN.id });

    // A file with two documents: two expenses of one file. A rejected one is deleted too. The file stays while the
    // other expense is of it, and goes with the last one.
    const id = await upload('Две фактури', 2);
    scanner.reads = () => ({ documents: [hotelOf([1], { number: read('0000008001') }), hotelOf([2], { number: read('0000008002') })] });
    await scan(id);
    const [first, second] = await expensesOfFile(id);
    if (first === undefined || second === undefined) throw new Error('The file gave no two expenses');
    expect(await filesOf(futureX)).toBe(rowsBefore + 3);
    const waiting = await get(first.id);
    await expenses.reject(YOAN, futureX, first.id, { version: waiting.version, reason: 'duplicate' }, ORIGIN);
    await expenses.delete(YOAN, futureX, first.id);
    expect([await filesOf(futureX), (await get(second.id)).pages.map((page) => page.pageNumber)]).toEqual([rowsBefore + 3, [2]]);
    await expenses.delete(YOAN, futureX, second.id);
    expect([await filesOf(futureX), stored(futureX)]).toEqual([rowsBefore, pathsBefore]);

    // While it is being scanned an expense is not deleted.
    const busy = await upload('Сканира се');
    expect(await refusalOf(expenses.delete(YOAN, futureX, busy))).toMatchObject({ code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', status: 409 });
  });

  test('an expense whose recipient is another company of the person is moved there with its file: it is there with every value, and this company no longer sees anything of it', async () => {
    const here = { rows: await filesOf(futureX), paths: stored(futureX) };
    const there = { rows: await filesOf(dimiConsult), paths: stored(dimiConsult) };
    const own = await hotel({ recipient: DIMI });
    expect(own.moveTo).toEqual({ companyId: dimiConsult, name: 'Дими Консулт ООД' });
    expect(flagged(own)).toEqual([['error', 'recipientEik', 'Получателят в документа е „Дими Консулт ООД“, ЕИК 131071587, а не тази фирма. Ако сканирането го е прочело грешно, поправи го по снимката. Ако документът е за друга фирма, отхвърли разхода или го премести във „Дими Консулт ООД“.']]);
    const lines = await linesOf(own.id);

    // With a version read earlier nothing moves.
    expect(await refusalOf(expenses.move(YOAN, futureX, own.id, { version: own.version - 1, companyId: dimiConsult }, ORIGIN))).toMatchObject({ code: 'VERSION_CONFLICT', status: 409 });
    expect([(await get(own.id)).status, await filesOf(dimiConsult)]).toEqual(['awaiting_confirmation', there.rows]);

    expect(await expenses.move(YOAN, futureX, own.id, { version: own.version, companyId: dimiConsult }, ORIGIN)).toEqual({ companyId: dimiConsult, expenseId: own.id });

    // Here: no expense, no block, no row of a line, no file, no byte.
    expect(await refusalOf(get(own.id))).toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect((await expenses.pending(YOAN, futureX, ORIGIN)).items.map((item) => item.id)).not.toContain(own.id);
    expect(Number((await owner.query('select count(*) as n from app.documents where id = $1 and company_id = $2', [own.id, futureX])).rows[0].n)).toBe(0);
    expect((await owner.query('select count(*) as n from app.document_vat_totals where document_id = $1 and company_id = $2', [own.id, futureX])).rows[0].n).toBe('0');
    expect([await filesOf(futureX), stored(futureX)]).toEqual([here.rows, here.paths]);

    // There: the expense awaits a confirmation with the same form and the same lines by rate, its page is an image of
    // that company, and nothing is flagged any more: the recipient is this company now.
    const moved = await expenses.get(YOAN, dimiConsult, own.id, ORIGIN);
    expect([moved.status, moved.everConfirmed, moved.moveTo, moved.fileName]).toEqual(['awaiting_confirmation', false, null, own.fileName]);
    expect({ ...formOf(moved), version: 0 }).toEqual({ ...formOf(own), version: 0 });
    expect(moved.problems).toEqual([]);
    expect(moved.pages.map((page) => [page.pageNumber, page.image.url.startsWith(`https://storage.test/${dimiConsult}/`), page.image.width])).toEqual([[1, true, own.pages[0]?.image.width]]);
    expect(await linesOf(own.id)).toEqual(lines.map((line) => ({ ...line, company: dimiConsult })));
    expect([await filesOf(dimiConsult), stored(dimiConsult).length]).toEqual([there.rows + 2, there.paths.length + 2]);
    const row = await kept(own.id);
    expect([row['company_id'], row['created_by'], row['file_id'] === (await kept(own.id))['file_id']]).toEqual([dimiConsult, YOAN.id, true]);
    expect((await expenses.pending(YOAN, dimiConsult, ORIGIN)).items.map((item) => item.id)).toContain(own.id);
    // The trail of the expense says both: it left, and it came, by the person who moved it.
    expect((await trail(own.id)).slice(-2)).toEqual([{ action: 'delete', actor_kind: 'user', actor: YOAN.id }, { action: 'insert', actor_kind: 'user', actor: YOAN.id }]);

    // There it is confirmed as any expense of that company.
    const sure = await expenses.confirm(YOAN, dimiConsult, own.id, { version: moved.version }, ORIGIN);
    expect([sure.status, (await table(dimiConsult)).items.map((item) => item.id)]).toEqual(['confirmed', [own.id]]);
    expect((await table()).items.map((item) => item.id)).not.toContain(own.id);
  });

  test('one of two documents of a file is moved: it takes only its own page, a scan again there adds no expense for the other document, and the one that stays keeps its file and its page', async () => {
    const here = await filesOf(futureX);
    const there = await filesOf(dimiConsult);
    const bytes = await pdf('Две фирми', 2);
    const id = ((await expenses.upload(YOAN, futureX, { bytes, originalName: 'Две фирми.pdf' }, randomUUID())) as UploadedExpense).expenseId;
    // The scanner of the test reads the whole file whatever pages it is given, as one that knows the file would.
    const seen: number[][] = [];
    scanner.reads = (input) => {
      seen.push(input.pages.map((page) => page.pageNumber));
      return { documents: [hotelOf([1], { number: read('0000008101') }), hotelOf([2], { number: read('0000008102'), recipient: DIMI })] };
    };
    await scan(id);
    const [first, second] = await expensesOfFile(id);
    if (first === undefined || second === undefined) throw new Error('The file gave no two expenses');
    // The file and the images of its two pages.
    expect(await filesOf(futureX)).toBe(here + 3);
    const own = await get(second.id);
    await expenses.move(YOAN, futureX, second.id, { version: own.version, companyId: dimiConsult }, ORIGIN);

    // Here the first document keeps its file and its page; nothing of the file went.
    const stays = await get(first.id);
    expect([stays.status, stays.fileName, stays.pages.map((page) => page.pageNumber), await filesOf(futureX)]).toEqual(['awaiting_confirmation', 'Две фирми.pdf', [1], here + 3]);
    // There: the file and the image of the one page of the moved expense, not the page of the other document.
    const moved = await expenses.get(YOAN, dimiConsult, second.id, ORIGIN);
    expect([moved.pages.map((page) => page.pageNumber), await filesOf(dimiConsult)]).toEqual([[2], there + 2]);

    // A scan again there is given that page alone and fills the moved expense; the other document gets no expense.
    seen.length = 0;
    await expenses.rescan(YOAN, dimiConsult, second.id, { version: moved.version }, ORIGIN);
    await expenses.scan({ companyId: dimiConsult, documentId: second.id }, false);
    expect(seen).toEqual([[2]]);
    const again = await expenses.get(YOAN, dimiConsult, second.id, ORIGIN);
    expect([again.status, again.number, again.pages.map((page) => page.pageNumber)]).toEqual(['awaiting_confirmation', '0000008102', [2]]);
    expect(again.problems.filter((problem) => problem.field === null)).toEqual([]);
    expect((await owner.query('select count(*)::int as n from app.documents where company_id = $1 and file_id = (select file_id from app.documents where id = $2)', [dimiConsult, second.id])).rows[0].n).toBe(1);

    // The same file uploaded in the other company by itself is that file: no second one is kept, and the moved expense
    // answers for it.
    const known = (await expenses.upload(YOAN, dimiConsult, { bytes, originalName: 'Две фирми.pdf' }, randomUUID())) as UploadedExpense;
    expect([known.alreadyUploaded, known.expenseId, await filesOf(dimiConsult)]).toEqual([true, second.id, there + 2]);
  });

  test('an expense moved into a company that has the same file already takes that file: no second one is kept there', async () => {
    const bytes = await pdf('Същият файл');
    const upload = async (companyId: string) => ((await expenses.upload(YOAN, companyId, { bytes, originalName: 'Същият файл.pdf' }, randomUUID())) as UploadedExpense).expenseId;
    scanner.reads = () => ({ documents: [hotelOf([1], { number: read('0000008201'), recipient: DIMI })] });
    const theirs = await upload(dimiConsult);
    await expenses.scan({ companyId: dimiConsult, documentId: theirs }, false);
    const there = await filesOf(dimiConsult);
    clock.at = new Date(clock.at.getTime() + 60_000);
    const ours = await upload(futureX);
    await scan(ours);
    const own = await get(ours);
    await expenses.move(YOAN, futureX, ours, { version: own.version, companyId: dimiConsult }, ORIGIN);
    expect(await filesOf(dimiConsult)).toBe(there);
    const moved = await expenses.get(YOAN, dimiConsult, ours, ORIGIN);
    // The two expenses are of the one file; the moved one is the second with this supplier and number, and says so.
    expect((await kept(ours))['file_id']).toBe((await kept(theirs))['file_id']);
    expect(moved.problems.map((problem) => [problem.severity, problem.field, problem.expenseId])).toEqual([['error', 'number', theirs]]);
  });

  test('an expense is not moved into a company the person has no access to, nor into one its document does not name; the database refuses the first by itself', async () => {
    // The recipient is the company of another person: there is nowhere to move it, and asking for it is refused.
    const hers = await hotel({ recipient: { name: read('Николова Одит ЕООД'), eik: read('175074752'), vatNumber: NONE } });
    expect(hers.moveTo).toBeNull();
    expect(flagged(hers)).toEqual([['error', 'recipientEik', 'Получателят в документа е „Николова Одит ЕООД“, ЕИК 175074752, а не тази фирма. Ако сканирането го е прочело грешно, поправи го по снимката. Ако документът е за друга фирма, отхвърли разхода.']]);
    const refusal = await refusalOf(expenses.move(YOAN, futureX, hers.id, { version: hers.version, companyId: ivaCompany }, ORIGIN));
    expect(refusal).toEqual({ code: 'EXPENSE_NOT_MOVED', status: 409, message: 'Разходът се мести само във фирмата, която документът сочи за получател, и само ако имаш достъп до нея.' });
    // The same answer for a company that does not exist: it does not say which companies there are.
    expect(await refusalOf(expenses.move(YOAN, futureX, hers.id, { version: hers.version, companyId: randomUUID() }, ORIGIN))).toEqual(refusal);
    // A company of the person the document does not name.
    expect(await refusalOf(expenses.move(YOAN, futureX, hers.id, { version: hers.version, companyId: dimiConsult }, ORIGIN))).toEqual(refusal);
    expect([(await get(hers.id)).status, await filesOf(ivaCompany)]).toEqual(['awaiting_confirmation', 0]);

    // Whatever the rule says, the transaction on two companies does not enter a company without an access, and takes
    // back what it did in the first one.
    const noAccess = db.withCompanyMoveTx({ userId: YOAN.id, fromCompanyId: futureX, toCompanyId: ivaCompany }, (tx) => repository.takeExpense(tx, hers.id), () => Promise.resolve('arrived'), () => new Error('no access to the other company'));
    await expect(noAccess).rejects.toThrow('no access to the other company');
    expect((await get(hers.id)).status).toBe('awaiting_confirmation');
    expect((await linesOf(hers.id)).length).toBe(2);

    // And with the settings of the other company forced by hand, RLS still refuses a row of a company without an access.
    await api.query('begin');
    await api.query("select set_config('app.user_id', $1, true), set_config('app.company_id', $2, true), set_config('app.actor_kind', 'user', true)", [YOAN.id, ivaCompany]);
    const insert = api.query(
      `insert into app.documents (id, created_at, created_by, updated_at, company_id, direction, kind, status, source, totals_source, net_cents, vat_cents, gross_cents)
       values ($1, now(), $2, now(), $3, 'expense', 'invoice', 'awaiting_confirmation', 'upload', 'printed', null, null, null)`,
      [randomUUID(), YOAN.id, ivaCompany],
    );
    await expect(insert).rejects.toThrow('row-level security');
    await api.query('rollback');
    // The other person sees nothing of it in her company, and nothing of this one.
    expect((await expenses.pending(IVA, ivaCompany, ORIGIN)).items).toEqual([]);
    expect(await refusalOf(expenses.get(IVA, futureX, hers.id, ORIGIN))).toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });
});
