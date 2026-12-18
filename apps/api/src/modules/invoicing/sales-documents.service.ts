import { Injectable } from '@nestjs/common';
import { type DocumentAction, type DocumentRate, type DocumentSnapshot, type DocumentSums, type Refusal, type SnapshotDocument, balanceOf, decide, replacementRefusal } from '@invoicely/domain/document';
import { SEQUENCE_DOCUMENT_KINDS, fillsGap, sequenceOf, startsSequence, voidNumber } from '@invoicely/domain/numbering';
import { type SheetLink, documentSheet, protocolRefusal, voidedNumberSheet, voidingProtocol } from '@invoicely/domain/sheet';
import { issuedEurCents, owedEurCents, paymentOf, registerRows, rowStateOf, showsGaps } from '@invoicely/domain/register';
import { ublOf } from '@invoicely/domain/ubl';
import { isVatRegisteredOn } from '@invoicely/domain/vat';
import {
  COUNTERPARTY_TYPES,
  type CounterpartyType,
  type CreateSalesDocument,
  type Currency,
  type DocumentKind,
  type DocumentSheet,
  ERROR_STATUS,
  EURO,
  type FieldError,
  type InvoiceVatRow,
  type InvoiceWarning,
  type IssueSalesDocument,
  NO_SUCH_BANK_ACCOUNT_MESSAGE,
  NO_SUCH_COUNTERPARTY_MESSAGE,
  NO_SUCH_PRODUCT_MESSAGE,
  NOT_ISSUED_MESSAGE,
  type Owed,
  SALES_DOCUMENTS_PAGE_SIZE,
  SALES_DOCUMENT_NOT_FOUND_MESSAGE,
  SALES_DOCUMENT_VERSION_CONFLICT_MESSAGE,
  type SalesDocument,
  type SalesDocumentEuro,
  type SalesDocumentKindFilter,
  type SalesDocumentLink,
  type SalesDocumentPayment,
  type SalesDocumentPdf,
  type SalesDocumentUbl,
  type SalesDocumentVatChange,
  type SalesDocumentsQuery,
  type SalesRegister,
  type UpdateSalesDocument,
  VALIDATION_FAILED_MESSAGE,
  type VoidNumber,
  type VoidSalesDocument,
  type VoidingProtocolPdf,
  counterpartyTypeOf,
} from '@invoicely/shared';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock, sofiaDate } from '../../common/clock/index.js';
import { type CompanyTx, Database, type SystemCompanyTx, uuidV7 } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { withIdempotency } from '../../common/idempotency/index.js';
import { type DocumentPdfData, Jobs } from '../../common/jobs/index.js';
import { companiesQueries } from '../companies/index.js';
import { counterpartiesQueries } from '../counterparties/index.js';
import { DocumentsService, type IssuedDocument, type IssuedDraft, IssuedDocumentsService, documentsQueries } from '../documents/index.js';
import { FilesService } from '../files/index.js';
import { FxService } from '../fx/index.js';
import { type PdfFileInfo, renderDocumentPdf, renderVoidingProtocolPdf } from './document-pdf.js';
import { type IssuerSnapshot, issuerOf, issuerSnapshotSchema, partyOf, partySnapshotSchema, sheetDocumentOf, ublDocumentOf, vatBreakdownOf } from './invoice-snapshots.js';
import * as repository from './invoicing.repository.js';
import { cursorOf, positionOfCursor } from './register-cursor.js';

// The sequence with gaps (ADR-0001): the one of the invoices and their notes, which „Анулирай номера“ works on.
const SEQUENCE = sequenceOf('invoice');

// The kinds of documents of each filter by kind of the register.
const KINDS_OF: Readonly<Record<SalesDocumentKindFilter, readonly DocumentKind[]>> = {
  invoice: ['invoice'],
  notes: ['credit_note', 'debit_note'],
  proforma: ['proforma'],
};

const PDF_MIME = 'application/pdf';

// The name of the PDF of a document: „faktura-0000000034.pdf“, „kreditno-izvestie-0000000111.pdf“.
const PDF_NAME_OF: Partial<Record<DocumentKind, string>> = {
  invoice: 'faktura',
  credit_note: 'kreditno-izvestie',
  debit_note: 'debitno-izvestie',
  proforma: 'proforma',
};
function pdfFileName(document: { readonly kind: DocumentKind; readonly number: string }): string {
  return `${PDF_NAME_OF[document.kind] ?? 'dokument'}-${document.number}.pdf`;
}

function notIssued(): AppError {
  return new AppError({ code: 'NOT_ISSUED', status: 409, message: NOT_ISSUED_MESSAGE });
}

// What a PDF is drawn from: the sheet of the document and what the file says about itself.
interface Printed {
  readonly sheet: DocumentSheet;
  readonly info: PdfFileInfo;
  readonly fileName: string;
}

// The name of the PDF of the protocol of the voiding of a document: „protokol-za-anulirane-0000000106.pdf“.
function protocolFileName(number: string): string {
  return `protokol-za-anulirane-${number}.pdf`;
}

// The name of the UBL file of a document: „ubl-0000000034.xml“.
function ublFileName(number: string): string {
  return `ubl-${number}.xml`;
}

// The same refusal for a document the company does not have and for one of another company: RLS shows neither.
function notFound(): AppError {
  return new AppError({ code: 'NOT_FOUND', status: 404, message: SALES_DOCUMENT_NOT_FOUND_MESSAGE });
}

function wrongFields(fields: readonly FieldError[]): AppError {
  return new AppError({ code: 'VALIDATION_FAILED', status: 400, message: VALIDATION_FAILED_MESSAGE, details: { fields } });
}

// A refusal of the rule of the document as the answer of the api.
function refused(refusal: Refusal): AppError {
  const details = refusal.fields !== undefined ? { fields: refusal.fields } : refusal.problems !== undefined ? { problems: refusal.problems } : undefined;
  return new AppError({ code: refusal.code, status: ERROR_STATUS[refusal.code], message: refusal.message, ...(details === undefined ? {} : { details }) });
}

// The name of a user as a document prints it: the full name, else the email.
function nameOf(user: AuthUser): string {
  const name = user.fullName?.trim() ?? '';
  return name === '' ? user.email : name;
}

// The actions of the rule that make a draft from another document: „КИ“ and „ДИ“, „Фактура по нея“, „Нов документ на
// негово място“.
type DraftFromAction = Extract<DocumentAction, { type: 'note' | 'invoiceByProforma' | 'replacement' }>;

// The status of the contract: the database keeps an issued document as ready, posted or exported.
function statusOf(status: string): SalesDocument['status'] {
  if (status === 'draft' || status === 'void') return status;
  return 'issued';
}

// The two sides as the rule of the document reads them and as an issued document keeps them.
type Party = counterpartiesQueries.CounterpartySnapshot & { readonly type: CounterpartyType };
type Issuer = IssuerSnapshot & { readonly vatRegisteredFrom: string | null };
type Snapshot = DocumentSnapshot<Party, Issuer>;

// The kind of the counterparty of an issued document, from its snapshot; null for a snapshot that does not say.
const counterpartyTypeSchema = z.object({ type: z.enum(COUNTERPARTY_TYPES).optional(), isPerson: z.boolean().optional(), country: z.string().nullable().optional() });
function counterpartyTypeOfSnapshot(snapshot: unknown): CounterpartyType | null {
  const parsed = counterpartyTypeSchema.safeParse(snapshot);
  if (!parsed.success) return null;
  const { type, isPerson, country } = parsed.data;
  if (type !== undefined) return type;
  return isPerson === undefined || country === undefined || country === null ? null : counterpartyTypeOf({ isPerson, country });
}

// Whether the document is a void number that fills a gap, by the rule of the numbering.
function fillsGapOf(document: IssuedDocument): boolean {
  return fillsGap({ status: statusOf(document.status), issuedAt: document.issuedAt });
}

// The name of the user who issued the document, as it was at „Издай“ (in the snapshot of the issuer); of a document
// issued before the snapshot kept it, as the reader sees the user now.
const issuedBySchema = z.object({ issuedByName: z.string().min(1) });
function issuedByNameOf(document: IssuedDocument): string | null {
  const kept = issuedBySchema.safeParse(document.issuerSnapshot);
  return kept.success ? kept.data.issuedByName : document.issuedByName;
}

function documentOf(document: IssuedDocument): SnapshotDocument {
  return {
    id: document.id,
    kind: document.kind,
    status: statusOf(document.status),
    fillsGap: fillsGapOf(document),
    reason: document.reason,
    rateBasis: document.rateBasis,
    correctsDocumentId: document.correctsDocumentId,
    basedOnDocumentId: document.basedOnDocumentId,
    replacesDocumentId: document.replacesDocumentId,
    number: document.number,
    counterpartyId: document.counterpartyId,
    issueDate: document.issueDate,
    taxEventDate: document.taxEventDate,
    dueDate: document.dueDate,
    currency: document.currency,
    paymentMethod: document.paymentMethod,
    orderReference: document.orderReference,
    bankAccountId: document.bankAccountId,
    note: document.note,
    freeLegalBasis: document.freeLegalBasis,
    lines: document.lines.map((line) => ({
      productId: line.productId,
      description: line.description,
      unitCode: line.unitCode,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      vatTreatmentId: line.vatTreatmentId,
      saveAsProduct: line.saveAsProduct,
    })),
  };
}

// The rate a document keeps, as the rule reads it; null for a document in euro and for a draft without a rate yet.
function keptRateOf(document: Pick<IssuedDocument, 'fxRate' | 'fxRateDate' | 'fxRateSource'>): DocumentRate | null {
  const { fxRate, fxRateDate, fxRateSource } = document;
  return fxRate === null || fxRateDate === null || fxRateSource === null ? null : { rate: fxRate, date: fxRateDate, source: fxRateSource };
}

// The sums in euro of a document in another currency as an answer carries them; null for a document in euro and while
// there is no rate.
function euroOf(
  currency: Currency,
  rate: { readonly rate: string; readonly date: string } | null,
  sums: { readonly netEurCents: number; readonly vatEurCents: number; readonly grossEurCents: number } | null,
): SalesDocumentEuro | null {
  if (currency === EURO || rate === null || sums === null) return null;
  return { rate: rate.rate, rateDate: rate.date, netCents: sums.netEurCents, vatCents: sums.vatEurCents, grossCents: sums.grossEurCents };
}

// The sales documents of a company: the register, and one document from „Фактура“ or „Проформа“ through its changes to
// „Издай“ or „Изтрий“, its payment, its sheet and its PDF, „Анулирай“ and the protocol of it, the drafts made from it and „Анулирай номера“. Every decision is a rule of packages/domain (document,
// register, numbering): here the snapshot the rule looks at is read, the rule is asked and its answer is written,
// through IssuedDocumentsService and DocumentsService (ADR-0004). The rate of a document in another currency is the
// one module fx gives for its currency and the date of its tax event; a note takes the one its invoice keeps, unless
// the person chose the one for the date of the note (ADR-0006). The audit trail of every change is written by the
// triggers of the tables.
@Injectable()
export class SalesDocumentsService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly jobs: Jobs,
    private readonly issuedDocuments: IssuedDocumentsService,
    private readonly products: DocumentsService,
    private readonly files: FilesService,
    private readonly rates: FxService,
  ) {}

  // GET /companies/{companyId}/sales-documents: a page of the register with its gaps in their place, and the sum of
  // what was issued in each of its months, of the whole filter.
  async register(user: AuthUser, companyId: string, query: SalesDocumentsQuery): Promise<SalesRegister> {
    const after = positionOfCursor(query.cursor);
    const q = (query.q ?? '').toLocaleLowerCase('bg');
    const kind = query.kind ?? null;
    const state = query.state ?? null;
    const filter: documentsQueries.SalesDocumentsFilter = { kinds: kind === null ? null : KINDS_OF[kind], state, q };
    const today = sofiaDate(this.clock.now());
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const read = await documentsQueries.listSalesDocuments(tx, filter, { after, limit: SALES_DOCUMENTS_PAGE_SIZE + 1 });
      const page = read.slice(0, SALES_DOCUMENTS_PAGE_SIZE).map((row) => ({ ...row, status: statusOf(row.status) }));
      const last = page.at(-1);
      const rows = registerRows(page, { today, gaps: showsGaps({ q, kind, state }) });
      const months = [...new Set(rows.map((row) => row.month))];
      const sums = await documentsQueries.salesMonthSums(tx, filter, months);
      return {
        items: rows.map((row) =>
          row.type === 'gap'
            ? { type: 'gap', from: row.from, to: row.to }
            : {
                type: 'document',
                id: row.document.id,
                kind: row.document.kind,
                number: row.document.number,
                issueDate: row.document.issueDate,
                counterpartyName: row.document.counterpartyName,
                state: row.state,
                currency: row.document.currency,
                grossCents: row.grossCents,
              },
        ),
        nextCursor: read.length > SALES_DOCUMENTS_PAGE_SIZE && last !== undefined ? cursorOf(last) : null,
        months: months.map((month) => ({
          month,
          issuedEurCents: issuedEurCents(sums.filter((sum) => sum.month === month).map((sum) => ({ ...sum, status: statusOf(sum.status) }))),
        })),
        documentCount: await documentsQueries.salesDocumentCount(tx),
      };
    });
  }

  // POST /companies/{companyId}/sales-documents with Idempotency-Key: „Фактура“ makes the draft at once, under the
  // lock of its sequence, as the rule gives it: the next number, today's date, one empty line.
  async create(user: AuthUser, companyId: string, input: CreateSalesDocument, key: string): Promise<unknown> {
    const at = this.clock.now();
    return this.db.withCompanyTx({ userId: user.id, companyId }, (tx) =>
      withIdempotency(tx, { key, action: `POST /companies/${companyId}/sales-documents`, body: input, companyId, at }, 201, async () => {
        await repository.lockSequence(tx, sequenceOf(input.kind));
        // A new draft is in euro, paid to the account in euro of the company, else to its main account; without an
        // account it is paid in cash (the rule).
        const account = await companiesQueries.defaultBankAccount(tx, EURO);
        const today = sofiaDate(at);
        const snapshot = await this.snapshot(tx, null, { kind: input.kind, taxEventDate: today, currency: EURO, bankAccountId: account?.id ?? null, around: null });
        const { draft, sums } = decide(snapshot, { type: 'newDraft', kind: input.kind, bankAccountId: account?.id ?? null });
        const id = await this.issuedDocuments.createDraft(tx, { ...draft, ...this.stored(sums) });
        return this.view(tx, await this.found(tx, id));
      }),
    );
  }

  // GET /companies/{companyId}/owed: „дължи“ of every counterparty with a sum other than zero, by the rule of the
  // register over its unpaid documents.
  async owed(user: AuthUser, companyId: string): Promise<Owed> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const sums = await documentsQueries.unpaidSumsByCounterparty(tx);
      const items = [...new Set(sums.map((sum) => sum.counterpartyId))].map((counterpartyId) => ({
        counterpartyId,
        owedEurCents: owedEurCents(
          sums.filter((sum) => sum.counterpartyId === counterpartyId).map((sum) => ({ ...sum, status: statusOf(sum.status), paidOn: null })),
        ),
      }));
      return { items: items.filter((item) => item.owedEurCents !== 0) };
    });
  }

  // GET /companies/{companyId}/sales-documents/{documentId}.
  async get(user: AuthUser, companyId: string, id: string): Promise<SalesDocument> {
    await this.refreshRates(user, companyId, id);
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => this.view(tx, await this.found(tx, id)));
  }

  // PATCH /companies/{companyId}/sales-documents/{documentId} with the version the user saw: the whole draft again, as
  // the rule answers it (the VAT of its lines after a new counterparty, its number, its sums). The answer says which
  // written lines carry another VAT than the one sent.
  async update(user: AuthUser, companyId: string, id: string, input: UpdateSalesDocument): Promise<SalesDocument> {
    // The rate the change is turned into euro by is loaded before the transaction, which holds the lock of the sequence.
    await this.rates.refresh(input.currency, input.taxEventDate);
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const before = await this.found(tx, id, false);
      await repository.lockSequence(tx, sequenceOf(before.kind));
      const locked = await this.found(tx, id, true);
      if (locked.status === 'draft' && locked.version !== input.version) throw await this.versionConflict(tx, locked);
      // The draft of the change, without what is not of the document: the version read.
      const fields = {
        number: input.number,
        reason: input.reason,
        rateBasis: input.rateBasis ?? locked.rateBasis,
        counterpartyId: input.counterpartyId,
        issueDate: input.issueDate,
        taxEventDate: input.taxEventDate,
        dueDate: input.dueDate,
        currency: input.currency,
        paymentMethod: input.paymentMethod,
        orderReference: input.orderReference,
        bankAccountId: input.bankAccountId,
        note: input.note,
        freeLegalBasis: input.freeLegalBasis,
        lines: input.lines,
      };
      const counterparty = await this.pointedTo(tx, input);
      const snapshot = await this.snapshot(tx, locked, {
        kind: locked.kind,
        taxEventDate: input.taxEventDate,
        currency: input.currency,
        bankAccountId: input.bankAccountId,
        around: input.number ?? locked.number,
      });
      const answer = decide(snapshot, { type: 'change', fields, counterparty, fillGap: input.fillGap });
      if (!answer.ok) throw refused(answer);
      if (!(await this.issuedDocuments.changeDraft(tx, id, input.version, { ...answer.draft, ...this.stored(answer.sums) }))) throw notFound();
      const vatChanges = answer.vatChanges.map(({ line, from, to }) => ({
        line,
        from: { vatTreatmentId: from.id, title: from.title },
        to: { vatTreatmentId: to.id, title: to.title },
      }));
      return this.view(tx, await this.found(tx, id), answer.warnings, vatChanges);
    });
  }

  // DELETE /companies/{companyId}/sales-documents/{documentId}: „Изтрий“, only a draft. Its number is free again: a
  // gap of the sequence when larger numbers are taken.
  async remove(user: AuthUser, companyId: string, id: string): Promise<void> {
    await this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const document = await this.found(tx, id, true);
      const answer = decide(await this.snapshot(tx, document), { type: 'remove' });
      if (!answer.ok) throw refused(answer);
      if (!(await this.issuedDocuments.deleteDraft(tx, id))) throw notFound();
    });
  }

  // POST /companies/{companyId}/sales-documents/{documentId}/issue with Idempotency-Key: one transaction asks the rule
  // under the lock of the sequence, keeps the products of the lines typed by hand, writes the number among the issued
  // ones and the snapshots of the two sides, and sends the job of the PDF. The document keeps the number of its draft
  // (ADR-0001). A refusal leaves the draft as it was.
  async issue(user: AuthUser, companyId: string, id: string, input: IssueSalesDocument, key: string): Promise<unknown> {
    const at = this.clock.now();
    const action = `POST /companies/${companyId}/sales-documents/${id}/issue`;
    await this.refreshRates(user, companyId, id);
    return this.db.withCompanyTx({ userId: user.id, companyId }, (tx) =>
      withIdempotency(tx, { key, action, body: input, companyId, at }, 200, async () => {
        const kind = (await this.found(tx, id)).kind;
        // Every issuing of the sequence waits here for the one before it: the order of the dates is checked against
        // the issued numbers next to this one, and no other number comes in between (ADR-0001).
        await repository.lockSequence(tx, sequenceOf(kind));
        const before = await this.found(tx, id, true);
        if (before.status === 'draft' && before.version !== input.version) throw await this.versionConflict(tx, before);
        const answer = decide(await this.snapshot(tx, before), { type: 'issue' });
        if (!answer.ok) throw refused(answer);

        // A line typed with no product points to the product kept for its name.
        const kept = await this.products.keepByName(tx, answer.products);
        const productOf = new Map(answer.products.flatMap((product, index) => product.lines.map((line) => [line, kept[index] ?? null] as const)));
        // The rule issues a document in another currency only with a rate, so its sums in euro are there.
        if (answer.sums.euro === null) throw new Error('issue: a document without its sums in euro');
        const lines = answer.sums.lines.map((line, index) => ({ ...line, productId: line.productId ?? productOf.get(index) ?? null }));
        const draft: IssuedDraft = { ...documentOf(before), ...this.stored({ ...answer.sums, lines }) };
        if (!(await this.issuedDocuments.changeDraft(tx, id, before.version, draft))) throw notFound();
        await repository.insertIssuedNumber(tx, {
          id: uuidV7(at.getTime()),
          sequenceId: uuidV7(at.getTime()),
          kind: sequenceOf(kind),
          number: before.number,
          documentId: id,
          at,
        });
        const issued = await this.issuedDocuments.markIssued(tx, {
          id,
          version: before.version + 1,
          vatPeriod: answer.vatPeriod,
          accountingPeriod: answer.accountingPeriod,
          counterpartySnapshot: answer.counterpartySnapshot,
          // With the name of who issues it, as it is now: the sheet prints it from here, so every PDF of the document
          // says the same, whoever reads it and whenever.
          issuerSnapshot: { ...answer.issuerSnapshot, issuedByName: nameOf(user) },
        });
        if (!issued) throw notFound();
        // The archive copy of the PDF, only where Storage is set up; nobody waits for it.
        if (this.files.canStore) await this.jobs.enqueueDocumentPdf(tx, id);
        return this.view(tx, await this.found(tx, id));
      }),
    );
  }

  // PUT /companies/{companyId}/sales-documents/{documentId}/payment: „Платена“ with today's day in Sofia, or
  // „Неплатена“. Only an issued document; said twice it is the same payment.
  async setPayment(user: AuthUser, companyId: string, id: string, input: SalesDocumentPayment): Promise<SalesDocument> {
    const today = sofiaDate(this.clock.now());
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const document = await this.found(tx, id, true);
      const change = paymentOf({ status: statusOf(document.status), paidOn: document.paidOn }, input.paid, today);
      if (!change.ok) throw new AppError({ code: change.code, status: ERROR_STATUS[change.code], message: change.message });
      if (change.paidOn !== document.paidOn && !(await this.issuedDocuments.setPayment(tx, id, change.paidOn))) throw notFound();
      return this.view(tx, await this.found(tx, id));
    });
  }

  // POST /companies/{companyId}/sales-documents/{documentId}/void with Idempotency-Key: „Анулирай“ of an issued
  // document, as the rule lets it. Under the lock of its sequence, as „Издай“ is: a note to the invoice is not issued
  // in between. The reason, who and when are kept on the document and on its number among the issued ones: one
  // moment for both, the one of the request.
  async void(user: AuthUser, companyId: string, id: string, input: VoidSalesDocument, key: string): Promise<unknown> {
    const at = this.clock.now();
    const action = `POST /companies/${companyId}/sales-documents/${id}/void`;
    return this.db.withCompanyTx({ userId: user.id, companyId }, (tx) =>
      withIdempotency(tx, { key, action, body: input, companyId, at }, 200, async () => {
        await repository.lockSequence(tx, sequenceOf((await this.found(tx, id)).kind));
        const document = await this.found(tx, id, true);
        const answer = decide(await this.snapshot(tx, document), { type: 'void', reason: input.reason });
        if (!answer.ok) throw refused(answer);
        if (!(await this.issuedDocuments.markVoid(tx, id, answer.voidReason, at))) throw notFound();
        await repository.voidIssuedNumber(tx, { documentId: id, reason: answer.voidReason, at });
        // The archive copy of the PDF is made again: it now says that the document is void.
        if (this.files.canStore) await this.jobs.enqueueDocumentPdf(tx, id);
        return this.view(tx, await this.found(tx, id));
      }),
    );
  }

  // POST /companies/{companyId}/sales-documents/{documentId}/notes, /invoice and /replacement with Idempotency-Key: a
  // draft made from the document `id` as the rule gives it (a note to an invoice, an invoice by a proforma, a new
  // document in the place of a void one), under the lock of the sequence of the new draft.
  async draftFrom(user: AuthUser, companyId: string, id: string, action: DraftFromAction, key: string): Promise<unknown> {
    const at = this.clock.now();
    const route = { note: 'notes', invoiceByProforma: 'invoice', replacement: 'replacement' }[action.type];
    // The new draft is of today, in the currency of the document it is made from.
    await this.refreshRates(user, companyId, id, sofiaDate(at));
    return this.db.withCompanyTx({ userId: user.id, companyId }, (tx) =>
      withIdempotency(tx, { key, action: `POST /companies/${companyId}/sales-documents/${id}/${route}`, body: action, companyId, at }, 201, async () => {
        const kind = action.type === 'note' ? action.kind : action.type === 'invoiceByProforma' ? 'invoice' : (await this.found(tx, id)).kind;
        await repository.lockSequence(tx, sequenceOf(kind));
        const source = await this.found(tx, id, true);
        const snapshot = await this.snapshot(tx, source, { kind, taxEventDate: sofiaDate(at), currency: source.currency, bankAccountId: source.bankAccountId, around: null, newDraft: true });
        const answer = decide(snapshot, action);
        if (!answer.ok) throw refused(answer);
        const draftId = await this.issuedDocuments.createDraft(tx, { ...answer.draft, ...this.stored(answer.sums) });
        return this.view(tx, await this.found(tx, draftId));
      }),
    );
  }

  // POST /companies/{companyId}/sales-documents/void-number with Idempotency-Key: „Анулирай номера“ of a gap of the
  // sequence of the invoices, under the lock of the sequence: a void invoice with that number, and the number among
  // the issued ones as void, with the reason, who and when (ADR-0001). The void invoice keeps the snapshot of its
  // issuer, the company as it is now, as „Издай“ keeps it, with no bank account: nothing is paid by it.
  async voidNumber(user: AuthUser, companyId: string, input: VoidNumber, key: string): Promise<unknown> {
    const at = this.clock.now();
    const action = `POST /companies/${companyId}/sales-documents/void-number`;
    return this.db.withCompanyTx({ userId: user.id, companyId }, (tx) =>
      withIdempotency(tx, { key, action, body: input, companyId, at }, 201, async () => {
        await repository.lockSequence(tx, SEQUENCE);
        const taken = await documentsQueries.sequenceNumbers(tx, {
          kinds: SEQUENCE_DOCUMENT_KINDS[SEQUENCE],
          exceptId: null,
          issuedOnly: false,
          around: input.number,
        });
        const voiding = voidNumber({ number: input.number, taken: taken.map((other) => other.number), today: sofiaDate(at) });
        if (!voiding.ok) throw new AppError({ code: voiding.code, status: ERROR_STATUS[voiding.code], message: voiding.message });
        const { document } = voiding;
        const id = await this.issuedDocuments.createVoidedNumber(
          tx,
          { kind: document.kind, number: document.number, issueDate: document.issueDate, voidReason: document.voidReason, issuerSnapshot: await this.issuerWith(tx, null) },
          at,
        );
        await repository.insertVoidedNumber(tx, {
          id: uuidV7(at.getTime()),
          sequenceId: uuidV7(at.getTime()),
          kind: SEQUENCE,
          number: document.number,
          documentId: id,
          reason: document.voidReason,
          at,
        });
        return this.view(tx, await this.found(tx, id));
      }),
    );
  }

  // GET /companies/{companyId}/sales-documents/{documentId}/sheet: „Покажи документа“, the sheet of an issued or a
  // void document as the rule of packages/domain (sheet) gives it. The PDF is drawn from the same one.
  async sheet(user: AuthUser, companyId: string, id: string): Promise<DocumentSheet> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => (await this.printed(tx, await this.found(tx, id))).sheet);
  }

  // GET /companies/{companyId}/sales-documents/{documentId}/pdf: the PDF made now from the sheet of the document, so
  // two downloads carry the same data. It is drawn after the transaction: no row is held while the file is drawn.
  async pdf(user: AuthUser, companyId: string, id: string): Promise<SalesDocumentPdf> {
    const printed = await this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => this.printed(tx, await this.found(tx, id)));
    const bytes = await renderDocumentPdf(printed.sheet, printed.info);
    return { fileName: printed.fileName, contentBase64: Buffer.from(bytes).toString('base64') };
  }

  // GET /companies/{companyId}/sales-documents/{documentId}/voiding-protocol: the protocol of the voiding of a void
  // document (ЗДДС чл. 116, ал. 4) as a PDF, with the documents issued in its place; whether there is one is the rule
  // of packages/domain (sheet). Its date is the day of „Анулирай“ in Sofia.
  async voidingProtocol(user: AuthUser, companyId: string, id: string): Promise<VoidingProtocolPdf> {
    const { protocol, info, fileName } = await this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const document = await this.found(tx, id);
      const refusal = protocolRefusal({ status: statusOf(document.status), fillsGap: fillsGapOf(document) });
      if (refusal !== null) throw new AppError({ code: refusal.code, status: ERROR_STATUS[refusal.code], message: refusal.message });
      const { voidedAt, voidReason } = document;
      if (voidedAt === null || voidReason === null) throw new Error('a void document without the moment and the reason of its voiding');
      const issuer = issuerOf(issuerSnapshotSchema.parse(document.issuerSnapshot));
      const replacements = (await documentsQueries.documentsPointingTo(tx, id)).filter((other) => other.relation === 'replaces' && statusOf(other.status) === 'issued');
      const made = voidingProtocol({
        kind: document.kind,
        number: document.number,
        issueDate: document.issueDate,
        voidReason,
        voidedOn: sofiaDate(voidedAt),
        issuer,
        recipient: partyOf(partySnapshotSchema.parse(document.counterpartySnapshot)),
        replacements: replacements.map((other) => ({ kind: other.kind, number: other.number, issueDate: other.issueDate })),
      });
      return {
        protocol: made,
        info: { title: `${made.title} ${document.number}`, author: issuer.name, createdAt: voidedAt },
        fileName: protocolFileName(document.number),
      };
    });
    const bytes = await renderVoidingProtocolPdf(protocol, info);
    return { fileName, contentBase64: Buffer.from(bytes).toString('base64') };
  }

  // GET /companies/{companyId}/sales-documents/{documentId}/ubl: the UBL file (UBL 2.1 by EN 16931) made now from what
  // the issued document keeps: the snapshots of its two sides, its lines, the sums of each of its VAT treatments and
  // the category of each treatment. The file, and whether the document has one, is the rule of packages/domain (ubl).
  async ubl(user: AuthUser, companyId: string, id: string): Promise<SalesDocumentUbl> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const document = await this.found(tx, id);
      const treatments = await this.treatmentsOf(tx, [...document.lines, ...document.vatTotals]);
      const [corrected] = document.correctsDocumentId === null ? [] : await documentsQueries.linkedDocuments(tx, [document.correctsDocumentId]);
      const answer = ublOf(ublDocumentOf({ ...document, status: statusOf(document.status) }, treatments, corrected ?? null));
      if (!answer.ok) throw new AppError({ code: answer.code, status: ERROR_STATUS[answer.code], message: answer.message });
      return { fileName: ublFileName(document.number), contentBase64: Buffer.from(answer.xml, 'utf8').toString('base64') };
    });
  }

  // The job invoicing.pdf: the archive copy of the PDF of an issued document in Storage (the copy is an archive, the
  // numbering is checked by issued_numbers). A second run for the same document finds the file and does nothing; an
  // api without Storage keeps nothing and does not fail the job. „Анулирай“ lets the copy go and sends the job again,
  // so the copy kept is the one that says the document is void.
  async makePdf({ companyId, documentId }: DocumentPdfData): Promise<void> {
    if (!this.files.canStore) return;
    await this.db.withSystemCompanyTx(companyId, async (tx) => {
      const document = await documentsQueries.getIssuedDocument(tx, documentId, true);
      if (document === null || document.issuedAt === null || document.issuedById === null) {
        throw new Error('invoicing.pdf: the company has no such issued document');
      }
      if (document.pdfFileId !== null) return;
      const printed = await this.printed(tx, document);
      const bytes = await renderDocumentPdf(printed.sheet, printed.info);
      const stored = await this.files.storeForJob(tx, { bytes, mime: PDF_MIME, originalName: printed.fileName }, document.issuedById);
      await this.issuedDocuments.setPdfFile(tx, documentId, stored.id);
    });
  }

  // What is printed of an issued or a void document: its sheet, made from the snapshots of the two sides, the lines and
  // the sums as they were at „Издай“, and the documents it names. A draft has none: 409 NOT_ISSUED. The file is dated
  // at „Издай“, of a void document at „Анулирай“. A void number that fills a gap was never issued and keeps only the
  // snapshot of its issuer: its sheet names the company as it was at „Анулирай номера“, the number, that day and the
  // reason.
  private async printed(tx: CompanyTx | SystemCompanyTx, document: IssuedDocument): Promise<Printed> {
    const { issuedAt, voidedAt, voidReason } = document;
    if (fillsGapOf(document) && voidedAt !== null && voidReason !== null) {
      const issuer = issuerOf(issuerSnapshotSchema.parse(document.issuerSnapshot));
      const sheet = voidedNumberSheet({ kind: document.kind, number: document.number, voidedOn: document.issueDate, voidReason, issuer });
      return { sheet, info: { title: `${sheet.title} ${document.number}`, author: issuer.name, createdAt: voidedAt }, fileName: pdfFileName(document) };
    }
    if (issuedAt === null) throw notIssued();
    const lines = document.lines.map((line) => ({ ...line, unitPrice: line.unitPrice ?? '0' }));
    const euro = euroOf(document.currency, document.fxRate === null || document.fxRateDate === null ? null : { rate: document.fxRate, date: document.fxRateDate }, document);
    const named = await documentsQueries.linkedDocuments(
      tx,
      [document.correctsDocumentId, document.basedOnDocumentId].filter((id) => id !== null),
    );
    const linkTo = (id: string | null): SheetLink | null => {
      const other = named.find((one) => one.id === id);
      return other === undefined ? null : { number: other.number, issueDate: other.issueDate };
    };
    const data = sheetDocumentOf({ ...document, issuedByName: issuedByNameOf(document), lines, euro }, await this.vatBreakdown(tx, document), {
      corrects: linkTo(document.correctsDocumentId),
      basedOn: linkTo(document.basedOnDocumentId),
    });
    const sheet = documentSheet(data);
    return {
      sheet,
      info: { title: `${sheet.title} ${document.number}`, author: data.issuer.name, createdAt: document.voidedAt ?? issuedAt },
      fileName: pdfFileName(document),
    };
  }

  // Before the transaction of a request that shows or keeps the sums in euro of the document `id`: module fx loads
  // what the ECB has published when its table does not reach the date, outside the transaction, so nothing waits for
  // the ECB while a row or the lock of a sequence is held. For the date of the tax event of a draft, or for `date`
  // (the day of a draft made from the document). An issued document keeps its rate and asks for none.
  private async refreshRates(user: AuthUser, companyId: string, id: string, date?: string): Promise<void> {
    const document = await this.db.withCompanyTx({ userId: user.id, companyId }, (tx) => documentsQueries.getIssuedDocument(tx, id));
    if (document === null) return;
    if (date !== undefined) await this.rates.refresh(document.currency, date);
    else if (document.issuedAt === null) await this.rates.refresh(document.currency, document.taxEventDate);
  }

  private async found(tx: CompanyTx, id: string, lock = false): Promise<IssuedDocument> {
    const document = await documentsQueries.getIssuedDocument(tx, id, lock);
    if (document === null) throw notFound();
    return document;
  }

  private async versionConflict(tx: CompanyTx, current: IssuedDocument): Promise<AppError> {
    return new AppError({
      code: 'VERSION_CONFLICT',
      status: 409,
      message: SALES_DOCUMENT_VERSION_CONFLICT_MESSAGE,
      details: { current: await this.view(tx, current) },
    });
  }

  // The records a change points to: each is of the company, else 400 on its field. The counterparty it names, as it
  // is now. The bank account is any account of the company: a document in dollars may be paid to an account in euro.
  private async pointedTo(tx: CompanyTx, input: UpdateSalesDocument): Promise<Party | null> {
    const fields: FieldError[] = [];
    const counterparty = input.counterpartyId === null ? null : await this.party(tx, input.counterpartyId);
    if (input.counterpartyId !== null && counterparty === null) {
      fields.push({ path: 'counterpartyId', code: 'NOT_FOUND', message: NO_SUCH_COUNTERPARTY_MESSAGE });
    }
    if (input.bankAccountId !== null) {
      const account = await companiesQueries.bankAccount(tx, input.bankAccountId);
      if (account === null) {
        fields.push({ path: 'bankAccountId', code: 'NOT_FOUND', message: NO_SUCH_BANK_ACCOUNT_MESSAGE });
      }
    }
    const productIds = [...new Set(input.lines.flatMap((line) => (line.productId === null ? [] : [line.productId])))];
    const products = new Set((productIds.length === 0 ? [] : await documentsQueries.listProductsByIds(tx, productIds)).map((product) => product.id));
    input.lines.forEach((line, index) => {
      if (line.productId !== null && !products.has(line.productId)) {
        fields.push({ path: `lines.${index}.productId`, code: 'NOT_FOUND', message: NO_SUCH_PRODUCT_MESSAGE });
      }
    });
    if (fields.length > 0) throw wrongFields(fields);
    return counterparty;
  }

  private async party(tx: CompanyTx, id: string): Promise<Party | null> {
    const counterparty = await counterpartiesQueries.getForSnapshot(tx, id);
    return counterparty === null ? null : { ...counterparty, type: counterpartyTypeOf(counterparty) };
  }

  // The company as it is now, with the bank account of the document: what an issued document keeps of its issuer.
  private async issuer(tx: CompanyTx, bankAccountId: string | null): Promise<Issuer> {
    const account = bankAccountId === null ? null : await companiesQueries.bankAccount(tx, bankAccountId);
    return this.issuerWith(tx, account);
  }

  // The company as it is now, without a bank account or with the one given.
  private async issuerWith(tx: CompanyTx | SystemCompanyTx, account: companiesQueries.CompanyBankAccount | null): Promise<Issuer> {
    const company = await companiesQueries.issuer(tx);
    if (company === null) throw notFound();
    return {
      name: company.name ?? '',
      eik: company.eik,
      vatNumber: company.vatNumber,
      vatRegisteredFrom: company.vatRegisteredFrom,
      street: company.street,
      streetNumber: company.streetNumber,
      postalCode: company.postalCode,
      city: company.city,
      country: company.country,
      iban: account?.iban ?? null,
      bankName: account?.bankName ?? null,
    };
  }

  // What the rule of the document looks at (DocumentSnapshot of packages/domain): the document, its counterparty and
  // the company as they are now, the treatments a document of this company may carry on the date of the tax event (a
  // company not registered for VAT that day has only the one for it), the numbers of its sequence next to `around`
  // (all of them, and the issued ones: the date of a draft is not a fact yet), the invoice it is a note to, the notes
  // to it, the rate of its currency for the date of the tax event (module fx: the last one the ECB published on that
  // date or before it), the rate its invoice keeps (of a note; of an issued invoice, to which a note is made, its own)
  // and today's day in Sofia. A change asks with the date, the currency, the bank account and the
  // number it sends. A draft made from the document (`newDraft`) asks with the kind and the day of the new draft: the
  // sequence is the one the new draft joins, with the document itself in it, and the rate is the one of the currency of
  // the document for that day.
  private async snapshot(
    tx: CompanyTx,
    document: IssuedDocument | null,
    at?: {
      readonly kind: DocumentKind;
      readonly taxEventDate: string;
      readonly currency: Currency;
      readonly bankAccountId: string | null;
      readonly around: string | null;
      readonly newDraft?: boolean;
    },
  ): Promise<Snapshot> {
    const kind = at?.kind ?? document?.kind ?? 'invoice';
    const taxEventDate = at?.taxEventDate ?? document?.taxEventDate ?? sofiaDate(this.clock.now());
    const currency = at?.currency ?? document?.currency ?? EURO;
    const around = at === undefined ? (document?.number ?? null) : at.around;
    const corrected = document === null || document.correctsDocumentId === null ? [] : await documentsQueries.linkedDocuments(tx, [document.correctsDocumentId]);
    // A note changes the base of the supply of its invoice (ЗДДС чл. 115): its VAT is the one in force on the date of
    // the tax event of the invoice, with the registration of the company on that date.
    const note = kind === 'credit_note' || kind === 'debit_note';
    const invoiceDate = document?.kind === 'invoice' ? document.taxEventDate : corrected[0]?.taxEventDate;
    const treatmentDate = note && invoiceDate !== undefined ? invoiceDate : taxEventDate;
    const registration = await companiesQueries.vatRegistration(tx);
    const treatments = await documentsQueries.listSalesTreatments(tx, {
      documentKind: kind,
      date: treatmentDate,
      vatRegistered: registration !== null && isVatRegisteredOn(registration, treatmentDate),
    });
    const numbers = { kinds: SEQUENCE_DOCUMENT_KINDS[sequenceOf(kind)], exceptId: at?.newDraft === true ? null : (document?.id ?? null), around };
    const pointing = document === null ? [] : await documentsQueries.documentsPointingTo(tx, document.id);
    const linked = (other: documentsQueries.LinkedDocumentRow) => ({
      kind: other.kind,
      status: statusOf(other.status),
      number: other.number,
      sums: { currency: other.currency, grossCents: other.grossCents, byTreatment: other.byTreatment },
    });
    // Of a note: the other notes to its invoice, by which it may not take more than is left of it.
    const correctedNotes =
      document === null || document.correctsDocumentId === null
        ? []
        : (await documentsQueries.documentsPointingTo(tx, document.correctsDocumentId)).filter((other) => other.relation === 'corrects' && other.id !== document.id);
    // A line copied from an older document may carry a version of its VAT that no longer holds on the new date.
    const outdatedTreatments = document === null || note ? [] : await documentsQueries.listTreatmentsOutOfDate(tx, document.lines.map((line) => line.vatTreatmentId), treatmentDate);
    const all = await documentsQueries.sequenceNumbers(tx, { ...numbers, issuedOnly: false });
    const issued = await documentsQueries.sequenceNumbers(tx, { ...numbers, issuedOnly: true });
    return {
      document: document === null ? null : documentOf(document),
      counterparty: document === null || document.counterpartyId === null ? null : await this.party(tx, document.counterpartyId),
      issuer: await this.issuer(tx, at === undefined ? (document?.bankAccountId ?? null) : at.bankAccountId),
      treatments,
      sequence: [...all, ...issued.filter((one) => !all.some((other) => other.number === one.number))],
      rate: await this.rates.rateOn(tx, currency, taxEventDate),
      invoiceRate: document === null ? null : document.kind === 'invoice' ? (document.issuedAt === null ? null : keptRateOf(document)) : corrected[0] === undefined ? null : keptRateOf(corrected[0]),
      corrected: corrected[0] === undefined ? null : linked(corrected[0]),
      notes: pointing.filter((other) => other.relation === 'corrects').map(linked),
      replacements: pointing.filter((other) => other.relation === 'replaces').map(linked),
      invoices: pointing.filter((other) => other.relation === 'basedOn').map(linked),
      correctedNotes: correctedNotes.map(linked),
      outdatedTreatments,
      today: sofiaDate(this.clock.now()),
    };
  }

  // The answer of the rule as module documents stores it: the value on each line, the VAT once for each treatment, and
  // the same in euro with the rate they were turned by. A draft in another currency without a rate yet keeps no sums in
  // euro (0) and no rate: „Издай“ writes them, and the register counts only issued documents.
  private stored(sums: DocumentSums): Pick<
    IssuedDraft,
    'lines' | 'vatTotals' | 'netCents' | 'vatCents' | 'grossCents' | 'netEurCents' | 'vatEurCents' | 'grossEurCents' | 'fxRate' | 'fxRateDate' | 'fxRateSource'
  > {
    const { euro, rate } = sums;
    return {
      lines: sums.lines.map((line, index) => ({ ...line, netEurCents: euro?.lines[index]?.netEurCents ?? 0 })),
      vatTotals: sums.byTreatment.map((row, index) => ({
        ...row,
        netEurCents: euro?.byTreatment[index]?.netEurCents ?? 0,
        vatEurCents: euro?.byTreatment[index]?.vatEurCents ?? 0,
      })),
      netCents: sums.netCents,
      vatCents: sums.vatCents,
      grossCents: sums.grossCents,
      netEurCents: euro?.netEurCents ?? 0,
      vatEurCents: euro?.vatEurCents ?? 0,
      grossEurCents: euro?.grossEurCents ?? 0,
      fxRate: rate?.rate ?? null,
      fxRateDate: rate?.date ?? null,
      fxRateSource: rate?.source ?? null,
    };
  }

  // The base and the VAT of each VAT treatment with its title and its ground, in the order the treatments first appear.
  private async vatBreakdown(tx: CompanyTx | SystemCompanyTx, document: Pick<IssuedDocument, 'vatTotals' | 'freeLegalBasis'>): Promise<InvoiceVatRow[]> {
    return vatBreakdownOf(document.vatTotals, await this.treatmentsOf(tx, document.vatTotals), document.freeLegalBasis);
  }

  // The VAT treatments the rows carry, each in the version the document was made with; null for one that is not there.
  private async treatmentsOf(
    tx: CompanyTx | SystemCompanyTx,
    rows: readonly { readonly vatTreatmentId: string }[],
  ): Promise<Map<string, documentsQueries.VatTreatmentVersion | null>> {
    const treatments = new Map<string, documentsQueries.VatTreatmentVersion | null>();
    for (const id of new Set(rows.map((row) => row.vatTreatmentId))) treatments.set(id, await documentsQueries.getVatTreatment(tx, id));
    return treatments;
  }

  // The document of an answer. The two sides of a draft are as they are now; of an issued document, its snapshots; a
  // void number that was never issued has no counterparty, and its issuer is the snapshot it keeps. A draft says what
  // remains before „Издай“, by the rule; `warnings` are the ones of the change just made (the number fills a gap), and
  // `vatChanges` the written lines whose VAT it moved. The sums in euro of an issued document are the ones it keeps,
  // with the rate it was issued with; of a draft, the ones the rule gives with the rate of now.
  private async view(tx: CompanyTx, document: IssuedDocument, warnings: readonly InvoiceWarning[] = [], vatChanges: readonly SalesDocumentVatChange[] = []): Promise<SalesDocument> {
    const issued = document.issuedAt !== null;
    const status = statusOf(document.status);
    const snapshot = issued ? null : await this.snapshot(tx, document);
    const remaining = snapshot === null || status !== 'draft' ? null : decide(snapshot, { type: 'remaining' });
    const counterparty = issued ? partySnapshotSchema.parse(document.counterpartySnapshot) : (snapshot?.counterparty ?? null);
    const euro =
      remaining?.ok === true
        ? euroOf(document.currency, remaining.sums.rate, remaining.sums.euro)
        : euroOf(document.currency, document.fxRate === null || document.fxRateDate === null ? null : { rate: document.fxRate, date: document.fxRateDate }, document);
    const issuer = issued || fillsGapOf(document) ? issuerSnapshotSchema.parse(document.issuerSnapshot) : (snapshot?.issuer ?? (await this.issuer(tx, document.bankAccountId)));
    // What the document points to and what points to it, each as the panel names and opens it.
    const today = sofiaDate(this.clock.now());
    const linkOf = (other: documentsQueries.LinkedDocumentRow): SalesDocumentLink => ({
      id: other.id,
      kind: other.kind,
      number: other.number,
      issueDate: other.issueDate,
      state: rowStateOf({ kind: other.kind, status: statusOf(other.status), dueDate: other.dueDate, paidOn: other.paidOn }, today),
    });
    const pointedTo = await documentsQueries.linkedDocuments(
      tx,
      [document.correctsDocumentId, document.basedOnDocumentId, document.replacesDocumentId].filter((id) => id !== null),
    );
    const pointed = (id: string | null): SalesDocumentLink | null => {
      const other = pointedTo.find((one) => one.id === id);
      return other === undefined ? null : linkOf(other);
    };
    const related = await documentsQueries.documentsPointingTo(tx, document.id);
    const issuedByName = issuedByNameOf(document);
    const invoice = pointedTo.find((one) => one.id === document.correctsDocumentId);
    const invoiceRate = document.currency === EURO || invoice === undefined ? null : keptRateOf(invoice);
    return {
      id: document.id,
      kind: document.kind,
      status,
      state: rowStateOf({ kind: document.kind, status, dueDate: document.dueDate, paidOn: document.paidOn }, today),
      number: document.number,
      startsSequence:
        status === 'draft' &&
        startsSequence(
          document.number,
          (snapshot?.sequence ?? []).map((other) => other.number),
        ),
      counterpartyId: document.counterpartyId,
      counterparty: counterparty === null ? null : partyOf(counterparty),
      counterpartyType: issued ? counterpartyTypeOfSnapshot(document.counterpartySnapshot) : (snapshot?.counterparty?.type ?? null),
      issuer: issuerOf(issuer),
      issueDate: document.issueDate,
      taxEventDate: document.taxEventDate,
      dueDate: document.dueDate,
      paidOn: document.paidOn,
      voidReason: document.voidReason,
      voidedOn: document.voidedAt === null ? null : sofiaDate(document.voidedAt),
      voidedBy: document.voidedById === null || document.voidedByName === null ? null : { id: document.voidedById, name: document.voidedByName },
      fillsGap: fillsGapOf(document),
      reason: document.reason,
      corrects: pointed(document.correctsDocumentId),
      basedOn: pointed(document.basedOnDocumentId),
      replaces: pointed(document.replacesDocumentId),
      related: related.map((other) => ({ ...linkOf(other), relation: other.relation })),
      replaceable:
        replacementRefusal(
          { status, fillsGap: fillsGapOf(document) },
          related.filter((other) => other.relation === 'replaces').map((other) => ({ kind: other.kind, status: statusOf(other.status), number: other.number })),
        ) === null,
      balance: balanceOf(
        { kind: document.kind, status, number: document.number, sums: { currency: document.currency, grossCents: document.grossCents, byTreatment: document.vatTotals } },
        related.map((other) => ({ kind: other.kind, status: statusOf(other.status), number: other.number, sums: { currency: other.currency, grossCents: other.grossCents, byTreatment: other.byTreatment } })),
      ),
      treatmentDate: invoice !== undefined && (document.kind === 'credit_note' || document.kind === 'debit_note') ? invoice.taxEventDate : document.taxEventDate,
      currency: document.currency,
      paymentMethod: document.paymentMethod,
      orderReference: document.orderReference,
      bankAccountId: document.bankAccountId,
      note: document.note,
      freeLegalBasis: document.freeLegalBasis,
      lines: document.lines.map((line) => ({
        productId: line.productId,
        description: line.description,
        unitCode: line.unitCode,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        vatTreatmentId: line.vatTreatmentId,
        saveAsProduct: line.saveAsProduct,
        vatRateBp: line.rateBp,
        netCents: line.netCents,
      })),
      totals: { netCents: document.netCents, vatCents: document.vatCents, grossCents: document.grossCents },
      euro,
      rateBasis: document.rateBasis,
      invoiceRate: invoiceRate === null ? null : { rate: invoiceRate.rate, rateDate: invoiceRate.date },
      vatBreakdown: await this.vatBreakdown(tx, document),
      warnings: [...(remaining?.ok === true ? remaining.warnings : []), ...warnings],
      vatChanges: [...vatChanges],
      problems: remaining?.ok === true ? [...remaining.problems] : [],
      vatPeriod: document.vatPeriod,
      issuedAt: document.issuedAt?.toISOString() ?? null,
      issuedBy: document.issuedById === null || issuedByName === null ? null : { id: document.issuedById, name: issuedByName },
      version: document.version,
    };
  }
}
