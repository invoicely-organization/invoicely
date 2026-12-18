import {
  ADD_A_LINE_MESSAGE,
  type BasisKind,
  type CounterpartyType,
  type Currency,
  DUE_BEFORE_ISSUE_MESSAGE,
  EURO,
  type DocumentKind,
  type FieldError,
  type FxRateSource,
  type IssuedDocumentStatus,
  NOT_READY_TO_ISSUE_MESSAGE,
  PRODUCT_NAME_MAX_LENGTH,
  type PaymentMethod,
  type ProductKind,
  type RateBasis,
  TAX_EVENT_AFTER_ISSUE_MESSAGE,
  type UnitCode,
  VAT_TREATMENT_NOT_ALLOWED_MESSAGE,
  counterpartyDataMissingMessage,
  alreadyIssuedMessage,
  bgDate,
  issuerDataMissingMessage,
  ISSUER_VAT_DATE_MISSING_MESSAGE,
  lateInvoiceMessage,
} from '@invoicely/shared';
import { type NumberWarning, type SequenceNumber, changeNumber, issueDateRefusal, nextNumber, sequenceOf } from '../numbering/index.ts';
import {
  type CounterpartyTreatment,
  type EuroTotals,
  type InvoiceTotals,
  type IssuerInvoiceData,
  type RecipientInvoiceData,
  defaultTreatment,
  invoiceAccountingPeriod,
  invoiceEuroTotals,
  invoiceTotals,
  invoiceVatPeriod,
  lateInvoiceDays,
  lineTreatmentsFor,
  missingIssuerInvoiceData,
  vatNumberWithoutRegistrationDate,
  missingRecipientInvoiceData,
  treatmentProblems,
} from '../vat/index.ts';
import { type LinkedSums, creditableByTreatment, invoiceableByTreatment, netsOf, outOfDateText, overCreditTexts, remainderLines } from './balance.ts';

// The one rule of a sales document. Every decision about a document is made here, from a snapshot of what the decision
// looks at and the action asked for: the answer is a refusal (a code and a text in Bulgarian) or the changes to write.
// The service reads the snapshot, asks and writes the answer; it decides nothing. The pieces are the rules of the
// numbering (ADR-0001), of the VAT by the counterparty and of the sums, in the currency of the document and in euro
// (ADR-0006).

/** A line of a draft, as it is written. */
export interface DraftLine {
  readonly productId: string | null;
  readonly description: string;
  readonly unitCode: UnitCode;
  /** A decimal as text with a point, up to 4 digits after it. */
  readonly quantity: string;
  /** As the quantity; null while no price is written. */
  readonly unitPrice: string | null;
  readonly vatTreatmentId: string;
  /** A line typed with no product becomes a product at „Издай“, unless the person declined it for this line. */
  readonly saveAsProduct: boolean;
}

/** What a draft holds. */
export interface DraftFields {
  readonly kind: DocumentKind;
  readonly number: string;
  readonly counterpartyId: string | null;
  readonly issueDate: string;
  readonly taxEventDate: string;
  readonly dueDate: string | null;
  /** The currency of the sums of the document: the euro, or a currency the ECB publishes a rate for. */
  readonly currency: Currency;
  readonly paymentMethod: PaymentMethod;
  /** The number of the order of the client. */
  readonly orderReference: string | null;
  readonly bankAccountId: string | null;
  readonly note: string | null;
  /**
   * The basis for not charging VAT the person wrote („Друго основание…“), printed for the lines whose treatment has no
   * basis of its own (ЗДДС чл. 114, ал. 1, т. 12). Null while no line has such a treatment.
   */
  readonly freeLegalBasis: string | null;
  /** Of a note: why it is issued, printed on it. Null for an invoice and a proforma. */
  readonly reason: string | null;
  /**
   * Which rate turns the sums into euro. A note documents a change of the base of the supply of its invoice (ЗДДС
   * чл. 115, ал. 1), and the euro of that base are by the rate at the moment its tax became due (чл. 26, ал. 6): so a
   * note starts with `invoice`, the rate its invoice was issued with, and the person may choose `tax_event_date`, the
   * rate for the date of the note itself. Every other document is `tax_event_date`.
   */
  readonly rateBasis: RateBasis;
  /** Of a note: the invoice it is to. */
  readonly correctsDocumentId: string | null;
  /** Of an invoice made by a proforma: the proforma. */
  readonly basedOnDocumentId: string | null;
  /** Of a document made in the place of a void one: the void one. */
  readonly replacesDocumentId: string | null;
  readonly lines: readonly DraftLine[];
}

export interface SnapshotDocument extends DraftFields {
  readonly id: string;
  readonly status: IssuedDocumentStatus;
  /** A void invoice that fills a gap of the sequence: it was never issued and has the number only. */
  readonly fillsGap: boolean;
}

/** What the rule reads of a document tied to the one of the snapshot. */
export interface LinkedDocument {
  readonly kind: DocumentKind;
  readonly status: IssuedDocumentStatus;
  readonly number: string;
  /** Its sums, where the rule of the balance reads them (balance.ts): the notes to an invoice, the invoices by a proforma. */
  readonly sums?: LinkedSums;
}

/** A version of a treatment a line carries that is not in force on the date of the tax event of the document. */
export interface OutdatedTreatment {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly validFrom: string;
  readonly validTo: string | null;
}

/** A VAT treatment the document may carry on the date of its tax event. */
export interface DocumentTreatment extends CounterpartyTreatment {
  readonly title: string;
  /** In basis points; null for a supply without a rate on the document. */
  readonly rateBp: number | null;
  /** The basis printed for a supply without VAT; null for a taxed one and for one whose basis the person writes. */
  readonly legalBasis: string | null;
  /** The kind of a supply without VAT (basisKindOf); null for one with a rate and for a company that is not registered. */
  readonly basisKind: BasisKind | null;
}

/** A supply without VAT whose basis is the text the person writes on the document, not one of the row. */
export function hasFreeBasis(treatment: Pick<DocumentTreatment, 'basisKind' | 'legalBasis'>): boolean {
  return treatment.basisKind !== null && treatment.legalBasis === null;
}

/**
 * Another document of the sequence of the document: its number, its date and whether it was issued (a draft and a
 * void number that fills a gap were not).
 */
export type TakenNumber = SequenceNumber;

/** What of a counterparty the rule reads; the snapshot of an issued document keeps the whole record it was given. */
export interface SnapshotCounterparty extends RecipientInvoiceData {
  readonly type: CounterpartyType;
  readonly vatNumber: string | null;
}

/** A rate of exchange as it was published: units of the currency for one euro, the day it is of and its source. */
export interface DocumentRate {
  readonly rate: string;
  readonly date: string;
  readonly source: FxRateSource;
}

/**
 * What a decision looks at: the document with its lines (null before it exists), its counterparty and the company as
 * they are now, the treatments the document may carry on the date of its tax event, the other documents of its
 * sequence (the smallest, the largest and the ones next to its number are enough), the rate of its currency for the date
 * of its tax event, the rate of its invoice and today's day in Sofia. For a change the treatments are the ones of the date of the tax event the
 * change sends, the sequence is around the number it sends, and the rate is of the currency and the date it sends.
 */
export interface DocumentSnapshot<C extends SnapshotCounterparty = SnapshotCounterparty, I extends IssuerInvoiceData = IssuerInvoiceData> {
  readonly document: SnapshotDocument | null;
  readonly counterparty: C | null;
  readonly issuer: I;
  readonly treatments: readonly DocumentTreatment[];
  readonly sequence: readonly TakenNumber[];
  /**
   * The last rate published for the currency of the document on the date of its tax event or before it (rateOn of
   * fx). Null for a document in euro and while there is no rate (a date in the future, rates not loaded yet).
   */
  readonly rate: DocumentRate | null;
  /**
   * The rate an invoice was issued with: of the invoice the document is a note to, and, when the document is itself an
   * issued invoice (a note is being made to it), its own. Null for an invoice in euro and for every other document.
   */
  readonly invoiceRate: DocumentRate | null;
  /** The invoice the document is a note to; null for every other document. */
  readonly corrected: LinkedDocument | null;
  /** The notes to the document, the drafts too. */
  readonly notes: readonly LinkedDocument[];
  /** The documents made in the place of the document („Нов документ на негово място“), the drafts and the void ones too. */
  readonly replacements: readonly LinkedDocument[];
  /** The invoices made by the document, a proforma („Фактура по нея“), the drafts and the void ones too. */
  readonly invoices: readonly LinkedDocument[];
  /** Of a note: the other notes to its invoice, the drafts and the void ones too. */
  readonly correctedNotes: readonly LinkedDocument[];
  /**
   * The versions of the treatments the lines carry whose days do not hold the date of the tax event: a line copied
   * from an older document may carry one that no longer holds on the date of the new one.
   */
  readonly outdatedTreatments: readonly OutdatedTreatment[];
  readonly today: string;
}

/** The fields of a draft as a change sends them; `number` null keeps the number of the draft. What it is tied to is not changed. */
export interface DraftChange extends Omit<DraftFields, 'kind' | 'number' | 'correctsDocumentId' | 'basedOnDocumentId' | 'replacesDocumentId'> {
  readonly number: string | null;
}

export type DocumentAction<C extends SnapshotCounterparty = SnapshotCounterparty> =
  /** „Фактура“: a new draft of this kind, paid to this bank account of the company. */
  | { readonly type: 'newDraft'; readonly kind: DocumentKind; readonly bankAccountId: string | null }
  /**
   * The draft as it is typed now, with the counterparty it names as it is now; the snapshot holds the one before.
   * `fillGap` says the person saw that the number sent is a gap of the sequence and takes it.
   */
  | { readonly type: 'change'; readonly fields: DraftChange; readonly counterparty: C | null; readonly fillGap?: boolean }
  /** „Остава: …“. */
  | { readonly type: 'remaining' }
  | { readonly type: 'issue' }
  | { readonly type: 'remove' }
  /**
   * „КИ“ and „ДИ“: a draft of a note to the invoice of the snapshot. For this action the counterparty of the snapshot
   * is the one of the invoice as it is now, and the treatments and the sequence are the ones of the new draft.
   */
  | { readonly type: 'note'; readonly kind: NoteKind }
  /** „Фактура по нея“: a draft of an invoice by the proforma of the snapshot; the rest of the snapshot as for a note. */
  | { readonly type: 'invoiceByProforma' }
  /** „Анулирай“ of the issued document of the snapshot, with the reason typed. */
  | { readonly type: 'void'; readonly reason: string }
  /** „Нов документ на негово място“: a draft in the place of the void document of the snapshot; the rest as for a note. */
  | { readonly type: 'replacement' };

export type NoteKind = 'credit_note' | 'debit_note';

/** What stops a draft from being issued: the field it belongs to (counterparty, issuer, number, issueDate, taxEventDate, dueDate, currency, reason, corrected, lines, or line-<place from 0>) and the text. */
export interface Problem {
  readonly field: string;
  readonly text: string;
}

export type RefusalCode = 'NOT_FOUND' | 'ALREADY_ISSUED' | 'VALIDATION_FAILED' | 'NOT_READY_TO_ISSUE' | 'NOT_ISSUED'
  | 'DOCUMENT_VOID'
  | 'NOT_AN_INVOICE'
  | 'NOT_A_PROFORMA'
  | 'HAS_ISSUED_NOTE'
  | 'NOT_VOID'
  | 'FILLS_GAP'
  | 'ALREADY_REPLACED'
  | 'FULLY_CREDITED'
  | 'FULLY_INVOICED'
  | 'HAS_DRAFT';
export interface Refusal {
  readonly ok: false;
  readonly code: RefusalCode;
  readonly message: string;
  /** Of VALIDATION_FAILED: each wrong field of the change, by its path in the contract. */
  readonly fields?: readonly FieldError[];
  /** Of NOT_READY_TO_ISSUE: what remains. */
  readonly problems?: readonly Problem[];
}

/** A line with the rate of its treatment and its value, as it is stored. */
export interface PricedLine extends DraftLine {
  readonly rateBp: number | null;
  readonly netCents: number;
}

/** The sums of a document in its currency: of each line, of each treatment (ADR-0006) and the totals; and in euro. */
export interface DocumentSums {
  readonly lines: readonly PricedLine[];
  readonly byTreatment: InvoiceTotals['byTreatment'];
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
  /** The rate the sums in euro are made with; null for a document in euro and while its currency has no rate. */
  readonly rate: DocumentRate | null;
  /**
   * The sums in euro: the base and the VAT of each treatment turned by themselves, the totals their sums. Of a
   * document in euro they are its sums; null for another currency while it has no rate.
   */
  readonly euro: EuroTotals | null;
}

/** A product „Издай“ keeps: of the lines typed with no product that carry this name, by their places from 0; its unit and kind are of the first one. */
export interface ProductToSave {
  readonly lines: readonly number[];
  readonly name: string;
  readonly unitCode: UnitCode;
  readonly kind: ProductKind;
}

export interface IssueWarning {
  readonly code: 'LATE_INVOICE';
  readonly message: string;
}

export interface NewDraft {
  readonly ok: true;
  readonly draft: DraftFields;
  readonly sums: DocumentSums;
}
/** A written line whose VAT the change of the counterparty moved: its place from 0, the treatment typed and the one it carries now. */
export interface VatChange {
  readonly line: number;
  readonly from: DocumentTreatment;
  readonly to: DocumentTreatment;
}
export interface DraftChanged {
  readonly ok: true;
  readonly draft: DraftFields;
  readonly sums: DocumentSums;
  /**
   * The written lines that carry another VAT than the one sent, because the one sent is not for the new counterparty:
   * the person is told, since the sums of the document changed with them. A line with nothing written follows the
   * counterparty and is not here. Empty for a change that leaves the counterparty as it was.
   */
  readonly vatChanges: readonly VatChange[];
  /**
   * The number sent is a gap of the sequence and the person has not said yet that they take it: the draft keeps the
   * number it had, the rest of the change is made.
   */
  readonly warnings: readonly NumberWarning[];
}
export interface Remaining {
  readonly ok: true;
  readonly problems: readonly Problem[];
  /** What the person is told and may still go on: the invoice is late. */
  readonly warnings: readonly IssueWarning[];
  /** The sums as „Издай“ would keep them now, with the rate of today's snapshot. */
  readonly sums: DocumentSums;
}
export interface Issued<C, I> {
  readonly ok: true;
  /** The two sides as they are at „Издай“: a later change of the counterparty or of the company does not touch them. */
  readonly counterpartySnapshot: C;
  readonly issuerSnapshot: I;
  readonly sums: DocumentSums;
  /**
   * The month of the VAT and the month of the accounting. Null for a proforma: it is not a tax document (not one of
   * ЗДДС чл. 112), so it is in no sales journal, and it records no supply, so nothing of it is posted.
   */
  readonly vatPeriod: string | null;
  readonly accountingPeriod: string | null;
  /** The lines typed with no product and not declined, one for each name. */
  readonly products: readonly ProductToSave[];
  readonly warnings: readonly IssueWarning[];
}
export interface Removed {
  readonly ok: true;
}
/** The document is void from now on; who and when are the ones of the request. */
export interface Voided {
  readonly ok: true;
  readonly voidReason: string;
}

// A new document is paid in 14 days, a proforma in 7.
function dueDays(kind: DocumentKind): number {
  return kind === 'proforma' ? 7 : 14;
}
const DEFAULT_UNIT: UnitCode = 'H87';

// 'YYYY-MM-DD' some days later; Date.UTC counts in UTC, so the time zone of the process changes nothing.
function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + days)).toISOString().slice(0, 10);
}

function refusal(code: RefusalCode, message: string, more: Pick<Refusal, 'fields' | 'problems'> = {}): Refusal {
  return { ok: false, code, message, ...more };
}

const isBlank = (text: string | null): boolean => (text ?? '').trim() === '';

const isNote = (kind: DocumentKind): kind is NoteKind => kind === 'credit_note' || kind === 'debit_note';

// A line as it was added, with nothing written in it: it follows the counterparty.
function isUntouched(line: DraftLine): boolean {
  return line.productId === null && isBlank(line.description) && line.unitPrice === null;
}

// The rate the sums in euro of a document are made with: of a note that takes the rate of its invoice, that one; of
// every other document the one for the date of its own tax event.
function rateOf(snapshot: DocumentSnapshot, document: Pick<DraftFields, 'kind' | 'rateBasis'>): DocumentRate | null {
  return isNote(document.kind) && document.rateBasis === 'invoice' ? snapshot.invoiceRate : snapshot.rate;
}

// The sums of the lines in `currency`, and in euro by `rate`, the rate of that currency the document takes (rateOf).
function sumsOf(lines: readonly DraftLine[], treatments: readonly DocumentTreatment[], currency: Currency, rate: DocumentRate | null): DocumentSums {
  const rates = new Map(treatments.map((treatment) => [treatment.id, treatment.rateBp]));
  const rated = lines.map((line) => ({ ...line, rateBp: rates.get(line.vatTreatmentId) ?? null }));
  const totals = invoiceTotals(rated.map((line) => ({ ...line, unitPrice: line.unitPrice ?? '0' })));
  const used = currency === EURO ? null : rate;
  return {
    lines: rated.map((line, index) => ({ ...line, netCents: totals.lines[index]?.netCents ?? 0 })),
    byTreatment: totals.byTreatment,
    netCents: totals.netCents,
    vatCents: totals.vatCents,
    grossCents: totals.grossCents,
    rate: used,
    // A euro is a euro: the rate of a document in euro is one.
    euro: currency === EURO ? invoiceEuroTotals(totals, '1') : used === null ? null : invoiceEuroTotals(totals, used.rate),
  };
}

// A line as „Ред“ adds it: nothing written, one piece.
function blankLine(vatTreatmentId: string): DraftLine {
  return { productId: null, description: '', unitCode: DEFAULT_UNIT, quantity: '1', unitPrice: null, vatTreatmentId, saveAsProduct: true };
}

const NO_SUCH_DOCUMENT = 'Няма такъв документ';

function newDraft(snapshot: DocumentSnapshot, action: Extract<DocumentAction, { type: 'newDraft' }>): NewDraft {
  const start = defaultTreatment(snapshot.treatments, null);
  const lines: DraftLine[] = start === undefined ? [] : [blankLine(start.id)];
  return {
    ok: true,
    draft: {
      kind: action.kind,
      number: nextNumber(snapshot.sequence.map((other) => other.number)),
      counterpartyId: null,
      issueDate: snapshot.today,
      taxEventDate: snapshot.today,
      dueDate: addDays(snapshot.today, dueDays(action.kind)),
      currency: EURO,
      // Paid to the account of the company; a company without one is paid in cash until it adds one.
      paymentMethod: action.bankAccountId === null ? 'cash' : 'bank_transfer',
      orderReference: null,
      bankAccountId: action.bankAccountId,
      note: null,
      freeLegalBasis: null,
      reason: null,
      rateBasis: 'tax_event_date',
      correctsDocumentId: null,
      basedOnDocumentId: null,
      replacesDocumentId: null,
      lines,
    },
    sums: sumsOf(lines, snapshot.treatments, EURO, null),
  };
}

// The draft the action is about; a refusal when there is none or it is not a draft any more.
function draftOf(snapshot: DocumentSnapshot): SnapshotDocument | Refusal {
  const { document } = snapshot;
  if (document === null) return refusal('NOT_FOUND', NO_SUCH_DOCUMENT);
  if (document.status === 'void') return refusal('ALREADY_ISSUED', 'Документът е анулиран и не се променя');
  if (document.status !== 'draft') return refusal('ALREADY_ISSUED', alreadyIssuedMessage(document.number));
  return document;
}

function change<C extends SnapshotCounterparty>(snapshot: DocumentSnapshot<C>, action: Extract<DocumentAction<C>, { type: 'change' }>): DraftChanged | Refusal {
  const before = draftOf(snapshot);
  if ('ok' in before) return before;
  const { fields: next, counterparty } = action;
  const fields: FieldError[] = [];
  const warnings: NumberWarning[] = [];

  // The number: another one is taken only when the rule of the numbering lets it (ADR-0001). A gap is a warning the
  // person sees before the number is taken: until they say so the draft keeps its number.
  let number = next.number ?? before.number;
  if (number !== before.number) {
    const answer = changeNumber({ sequence: sequenceOf(before.kind), number, issueDate: next.issueDate, others: snapshot.sequence });
    if (!answer.ok) fields.push({ path: 'number', code: answer.code, message: answer.message });
    else if (answer.warning !== null && action.fillGap !== true) {
      warnings.push(answer.warning);
      number = before.number;
    }
  }

  // A note is to the counterparty of its invoice.
  if (isNote(before.kind) && next.counterpartyId !== before.counterpartyId) {
    fields.push({ path: 'counterpartyId', code: 'NOTE_COUNTERPARTY_FIXED', message: 'Контрагентът на известието е този на фактурата му' });
  }
  // And in the currency of its invoice; which rate it takes is its `rateBasis`.
  if (isNote(before.kind) && next.currency !== before.currency) {
    fields.push({ path: 'currency', code: 'NOTE_CURRENCY_FIXED', message: 'Известието е във валутата на фактурата си' });
  }

  // The lines follow a counterparty that changed: an untouched line and a line whose VAT is not for the new one start
  // again. Of a written line that is said (`vatChanges`): its VAT is never another one without a word.
  let lines = next.lines;
  const vatChanges: VatChange[] = [];
  if (next.counterpartyId !== before.counterpartyId) {
    const followed = lineTreatmentsFor(
      lines.map((line) => ({ vatTreatmentId: line.vatTreatmentId, untouched: isUntouched(line) })),
      snapshot.treatments,
      counterparty?.type ?? null,
    );
    const byId = new Map(snapshot.treatments.map((treatment) => [treatment.id, treatment]));
    lines = lines.map((line, index) => {
      const vatTreatmentId = followed[index] ?? line.vatTreatmentId;
      const from = byId.get(line.vatTreatmentId);
      const to = byId.get(vatTreatmentId);
      if (vatTreatmentId !== line.vatTreatmentId && !isUntouched(line) && from !== undefined && to !== undefined) vatChanges.push({ line: index, from, to });
      return { ...line, vatTreatmentId };
    });
  }

  const allowed = new Set(snapshot.treatments.map((treatment) => treatment.id));
  lines.forEach((line, index) => {
    if (allowed.has(line.vatTreatmentId)) return;
    // A version that no longer holds on the date says until when it held and which one holds now.
    const outdated = snapshot.outdatedTreatments.find((one) => one.id === line.vatTreatmentId);
    const instead = outdated === undefined ? undefined : (snapshot.treatments.find((one) => one.code === outdated.code) ?? defaultTreatment(snapshot.treatments, counterparty?.type ?? null));
    const message = outdated === undefined ? VAT_TREATMENT_NOT_ALLOWED_MESSAGE : outOfDateText(outdated, next.taxEventDate, instead?.title ?? null);
    fields.push({ path: `lines.${index}.vatTreatmentId`, code: 'NOT_ALLOWED', message });
  });
  if (fields.length > 0) return refusal('VALIDATION_FAILED', 'Има грешки във формата', { fields });

  const draft: DraftFields = {
    ...next,
    kind: before.kind,
    number,
    lines,
    freeLegalBasis: freeLegalBasisOf(lines, snapshot.treatments, next.freeLegalBasis),
    reason: isNote(before.kind) ? next.reason : null,
    rateBasis: isNote(before.kind) ? next.rateBasis : 'tax_event_date',
    correctsDocumentId: before.correctsDocumentId,
    basedOnDocumentId: before.basedOnDocumentId,
    replacesDocumentId: before.replacesDocumentId,
  };
  return { ok: true, draft, sums: sumsOf(lines, snapshot.treatments, draft.currency, rateOf(snapshot, draft)), vatChanges, warnings };
}

// The text the person wrote is kept while a line has a treatment whose basis is that text; else there is none.
function freeLegalBasisOf(lines: readonly DraftLine[], treatments: readonly DocumentTreatment[], text: string | null): string | null {
  const byId = new Map(treatments.map((treatment) => [treatment.id, treatment]));
  return lines.some((line) => { const treatment = byId.get(line.vatTreatmentId); return treatment !== undefined && hasFreeBasis(treatment); }) ? text : null;
}

const BASIS_LAW = 'ЗДДС чл. 114, ал. 1, т. 12';

function problemsOf(snapshot: DocumentSnapshot, document: SnapshotDocument): Problem[] {
  const { counterparty, treatments } = snapshot;
  const problems: Problem[] = [];

  if (counterparty === null) problems.push({ field: 'counterparty', text: 'Избери контрагент.' });
  else {
    const missing = missingRecipientInvoiceData(counterparty);
    if (missing.length > 0) problems.push({ field: 'counterparty', text: `${counterpartyDataMissingMessage(missing)}.` });
  }

  const missingOfIssuer = missingIssuerInvoiceData(snapshot.issuer);
  if (missingOfIssuer.length > 0) problems.push({ field: 'issuer', text: `${issuerDataMissingMessage(missingOfIssuer)}.` });
  if (vatNumberWithoutRegistrationDate(snapshot.issuer)) problems.push({ field: 'issuer', text: `${ISSUER_VAT_DATE_MISSING_MESSAGE}.` });

  if (document.issueDate > snapshot.today) problems.push({ field: 'issueDate', text: 'Датата на издаване не може да е в бъдещето.' });
  if (document.taxEventDate > document.issueDate) problems.push({ field: 'taxEventDate', text: TAX_EVENT_AFTER_ISSUE_MESSAGE });
  if (document.dueDate !== null && document.dueDate < document.issueDate) problems.push({ field: 'dueDate', text: `${DUE_BEFORE_ISSUE_MESSAGE}.` });
  // The numbers of a sequence follow the dates: the date is between the dates of the issued numbers next to this one
  // (a draft and a void number that fills a gap are not in that order).
  const outOfOrder = issueDateRefusal({ number: document.number, issueDate: document.issueDate, others: snapshot.sequence });
  if (outOfOrder !== null) problems.push({ field: 'issueDate', text: outOfOrder.message });

  // The sums in euro are by the rate the document takes: without it there are none to keep. Of the ECB for the date of
  // the tax event; a note with the rate of its invoice waits for none (an invoice in another currency is issued only
  // with a rate, so there is one).
  if (document.currency !== EURO && rateOf(snapshot, document) === null) {
    const date = bgDate(document.taxEventDate);
    problems.push({
      field: 'currency',
      text:
        isNote(document.kind) && document.rateBasis === 'invoice'
          ? 'Фактурата няма запазен курс. Избери курса за датата на известието.'
          : document.taxEventDate > snapshot.today
            ? `ЕЦБ още няма курс за ${document.currency} за ${date}: данъчното събитие е в бъдещето.`
            : `Няма курс на ЕЦБ за ${document.currency} към ${date}. Опитай пак след малко.`,
    });
  }

  if (isNote(document.kind)) {
    if (isBlank(document.reason)) problems.push({ field: 'reason', text: 'Напиши основанието за известието.' });
    const { corrected } = snapshot;
    if (corrected !== null && corrected.status === 'void') {
      problems.push({ field: 'corrected', text: `Фактура № ${corrected.number} е анулирана: към нея не се издава известие.` });
    }
    // The credit notes to an invoice take at most its base and the bases of its debit notes (ЗДДС чл. 115).
    if (document.kind === 'credit_note' && corrected?.sums !== undefined) {
      const titles = new Map([...treatments, ...snapshot.outdatedTreatments].map((one) => [one.id, one.title]));
      for (const text of overCreditTexts({
        note: netsOf(document.lines),
        invoiceNumber: corrected.number,
        invoice: corrected.sums.byTreatment,
        otherNotes: snapshot.correctedNotes,
        currency: document.currency,
        titleOf: (id) => titles.get(id) ?? '',
      })) {
        problems.push({ field: 'corrected', text });
      }
    }
  }

  if (document.lines.length === 0) problems.push({ field: 'lines', text: `${ADD_A_LINE_MESSAGE}.` });
  const byId = new Map(treatments.map((treatment) => [treatment.id, treatment]));
  const ofTreatments = counterparty === null ? [] : treatmentProblems(document.lines.map((line) => line.vatTreatmentId), treatments, counterparty);
  document.lines.forEach((line, index) => {
    const field = `line-${index}`;
    const say = (text: string): void => void problems.push({ field, text: `Ред ${index + 1}: ${text}` });
    if (isBlank(line.description)) say('какво се продава?');
    if (line.unitPrice === null) say('липсва цена.');
    if (!/[1-9]/.test(line.quantity)) say('количеството е над нула.');
    if (!byId.has(line.vatTreatmentId)) {
      // A version that no longer holds (or does not hold yet) on the date says until when it held and which one holds
      // now; else the company is not registered on that date, or the treatment is not for this kind of document.
      const outdated = snapshot.outdatedTreatments.find((one) => one.id === line.vatTreatmentId);
      if (outdated !== undefined) {
        const instead = treatments.find((one) => one.code === outdated.code) ?? defaultTreatment(treatments, counterparty?.type ?? null);
        say(outOfDateText(outdated, document.taxEventDate, instead?.title ?? null));
      } else say('това ДДС не важи за фирмата на тази дата (по датата и по регистрацията ѝ по ДДС). Избери друго.');
    }
    for (const problem of ofTreatments.filter((found) => found.line === index)) {
      say(problem.code === 'VAT_NUMBER_REQUIRED' ? `„${problem.treatment.title}“ иска ДДС номер на контрагента.` : `„${problem.treatment.title}“ не е за този вид контрагент.`);
    }
  });

  // The basis for not charging VAT (Yoan, 18.12.2026): a document has one, for every line without VAT, and it is
  // printed on it (ЗДДС чл. 114, ал. 1, т. 12).
  const withoutVat = [...new Set(document.lines.map((line) => byId.get(line.vatTreatmentId)).filter((treatment) => treatment?.basisKind != null))];
  if (withoutVat.length > 1) {
    problems.push({
      field: 'basis',
      text: `Редовете без ДДС са с различни основания: ${withoutVat.map((treatment) => `„${treatment?.title}“`).join(', ')}. Документът има едно основание за неначисляване на ДДС за всички тях: избери едно.`,
    });
  } else if (withoutVat[0] !== undefined && hasFreeBasis(withoutVat[0]) && isBlank(document.freeLegalBasis)) {
    problems.push({ field: 'basis', text: `Напиши основанието за неначисляване на ДДС: законът иска то да е на документа (${BASIS_LAW}).` });
  }

  // A document paid by bank says where to pay: without an account the client does not know it, and the e-invoice is
  // not valid (EN 16931, BR-61). ЗДДС чл. 114 does not ask for it, so cash needs none.
  if (document.paymentMethod === 'bank_transfer' && document.bankAccountId === null) {
    problems.push({ field: 'bankAccountId', text: 'Плащане „По банка“ без банкова сметка: добави сметка в „Фирмата → Банкови сметки“ или избери „В брой“.' });
  }
  return problems;
}

function warningsOf(document: SnapshotDocument): IssueWarning[] {
  // A proforma is not a tax document: it has no term after a tax event.
  if (document.kind === 'proforma') return [];
  const late = lateInvoiceDays(document.issueDate, document.taxEventDate);
  return late === null ? [] : [{ code: 'LATE_INVOICE', message: lateInvoiceMessage(late) }];
}

function remaining(snapshot: DocumentSnapshot): Remaining | Refusal {
  const document = draftOf(snapshot);
  if ('ok' in document) return document;
  return {
    ok: true,
    problems: problemsOf(snapshot, document),
    warnings: warningsOf(document),
    sums: sumsOf(document.lines, snapshot.treatments, document.currency, rateOf(snapshot, document)),
  };
}

// The units of time: a line sold by the hour, day, month or year is a service.
const SERVICE_UNITS: readonly UnitCode[] = ['HUR', 'DAY', 'MON', 'ANN'];
// The treatments that say what is sold: the goods that leave the country, and the services to a business abroad.
const GOODS_TREATMENTS: readonly string[] = ['sale_icd_goods', 'sale_export_goods'];
const SERVICE_TREATMENTS: readonly string[] = ['sale_eu_services', 'sale_non_eu_services'];

// Whether a line typed with no product is goods or a service (a product is one of the two): its VAT says it when it is
// a supply of goods abroad or a service abroad; else a unit of time is a service and any other unit goods.
function productKindOf(line: DraftLine, treatment: DocumentTreatment | undefined): ProductKind {
  if (treatment !== undefined && GOODS_TREATMENTS.includes(treatment.code)) return 'goods';
  if (treatment !== undefined && SERVICE_TREATMENTS.includes(treatment.code)) return 'service';
  return SERVICE_UNITS.includes(line.unitCode) ? 'service' : 'goods';
}

function productsOf(lines: readonly DraftLine[], treatments: readonly DocumentTreatment[]): ProductToSave[] {
  const products = new Map<string, ProductToSave>();
  lines.forEach((line, index) => {
    const name = line.description.trim();
    // A text longer than the name of a product stays only the text of its line.
    if (line.productId !== null || !line.saveAsProduct || name === '' || name.length > PRODUCT_NAME_MAX_LENGTH) return;
    const key = name.toLocaleLowerCase('bg');
    const first = products.get(key);
    products.set(
      key,
      first === undefined
        ? { lines: [index], name, unitCode: line.unitCode, kind: productKindOf(line, treatments.find((treatment) => treatment.id === line.vatTreatmentId)) }
        : { ...first, lines: [...first.lines, index] },
    );
  });
  return [...products.values()];
}

function issue<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(snapshot: DocumentSnapshot<C, I>): Issued<C, I> | Refusal {
  const document = draftOf(snapshot);
  if ('ok' in document) return document;
  const problems = problemsOf(snapshot, document);
  const { counterparty } = snapshot;
  if (problems.length > 0 || counterparty === null) return refusal('NOT_READY_TO_ISSUE', NOT_READY_TO_ISSUE_MESSAGE, { problems });
  return {
    ok: true,
    counterpartySnapshot: counterparty,
    issuerSnapshot: snapshot.issuer,
    sums: sumsOf(document.lines, snapshot.treatments, document.currency, rateOf(snapshot, document)),
    vatPeriod: document.kind === 'proforma' ? null : invoiceVatPeriod(document.issueDate, document.taxEventDate),
    accountingPeriod: document.kind === 'proforma' ? null : invoiceAccountingPeriod(document.taxEventDate),
    products: productsOf(document.lines, snapshot.treatments),
    warnings: warningsOf(document),
  };
}

function remove(snapshot: DocumentSnapshot): Removed | Refusal {
  const document = draftOf(snapshot);
  return 'ok' in document ? document : { ok: true };
}

// A new draft made from the document of the snapshot: the next number of its sequence, today as its two dates, and the
// counterparty, the currency, the payment and the bank account of the document it comes from. A note takes the rate of
// its invoice; the sums in euro of every other one are by the rate of the snapshot, for these actions the rate for that
// currency today, the date of the tax event of the draft.
function draftFrom(snapshot: DocumentSnapshot, source: SnapshotDocument, fields: Pick<DraftFields, 'kind' | 'lines'> & Partial<DraftFields>): NewDraft {
  const draft: DraftFields = {
    number: nextNumber(snapshot.sequence.map((other) => other.number)),
    counterpartyId: source.counterpartyId,
    issueDate: snapshot.today,
    taxEventDate: snapshot.today,
    dueDate: addDays(snapshot.today, dueDays(fields.kind)),
    currency: source.currency,
    paymentMethod: source.paymentMethod,
    orderReference: null,
    bankAccountId: source.bankAccountId,
    note: null,
    freeLegalBasis: source.freeLegalBasis,
    reason: null,
    rateBasis: isNote(fields.kind) ? 'invoice' : 'tax_event_date',
    correctsDocumentId: null,
    basedOnDocumentId: null,
    replacesDocumentId: null,
    ...fields,
  };
  return { ok: true, draft, sums: sumsOf(draft.lines, snapshot.treatments, draft.currency, rateOf(snapshot, draft)) };
}

const NOTE_TO_ISSUED_INVOICE = 'Известие се прави само към издадена фактура';

function note(snapshot: DocumentSnapshot, action: Extract<DocumentAction, { type: 'note' }>): NewDraft | Refusal {
  const invoice = snapshot.document;
  if (invoice === null) return refusal('NOT_FOUND', NO_SUCH_DOCUMENT);
  if (invoice.kind !== 'invoice') return refusal('NOT_AN_INVOICE', NOTE_TO_ISSUED_INVOICE);
  if (invoice.status === 'draft') return refusal('NOT_ISSUED', NOTE_TO_ISSUED_INVOICE);
  if (invoice.status === 'void') return refusal('DOCUMENT_VOID', NOTE_TO_ISSUED_INVOICE);
  // A credit note starts with the lines of the invoice, to be changed; after other notes, with what is left of each
  // treatment, and none is made when nothing is left (ЗДДС чл. 115: the base does not go below zero). A debit note
  // starts with one empty line.
  let lines = invoice.lines;
  if (action.kind === 'credit_note' && snapshot.notes.some((other) => other.status === 'issued' && other.sums !== undefined)) {
    const left = creditableByTreatment(netsOf(invoice.lines), snapshot.notes);
    lines = remainderLines(left, `Остатък по фактура № ${invoice.number}`);
    if (lines.length === 0) {
      const credits = snapshot.notes.filter((other) => other.status === 'issued' && other.kind === 'credit_note').map((other) => `№ ${other.number}`);
      return refusal('FULLY_CREDITED', `Фактура № ${invoice.number} е кредитирана изцяло с кредитни известия ${credits.join(', ')}: по нея не остава какво да се намали. Ако някое известие е грешно, анулирай го.`);
    }
  }
  if (action.kind === 'debit_note') {
    const ofInvoice = snapshot.treatments.find((treatment) => treatment.id === invoice.lines[0]?.vatTreatmentId);
    const start = ofInvoice ?? defaultTreatment(snapshot.treatments, snapshot.counterparty?.type ?? null);
    lines = start === undefined ? [] : [blankLine(start.id)];
  }
  return draftFrom(snapshot, invoice, { kind: action.kind, correctsDocumentId: invoice.id, lines });
}

const INVOICE_BY_ISSUED_PROFORMA = 'Фактура се прави само по издадена проформа';

function invoiceByProforma(snapshot: DocumentSnapshot): NewDraft | Refusal {
  const proforma = snapshot.document;
  if (proforma === null) return refusal('NOT_FOUND', NO_SUCH_DOCUMENT);
  if (proforma.kind !== 'proforma') return refusal('NOT_A_PROFORMA', INVOICE_BY_ISSUED_PROFORMA);
  if (proforma.status === 'draft') return refusal('NOT_ISSUED', INVOICE_BY_ISSUED_PROFORMA);
  if (proforma.status === 'void') return refusal('DOCUMENT_VOID', INVOICE_BY_ISSUED_PROFORMA);
  // One invoice at a time: a draft by it is finished or deleted first.
  const draft = snapshot.invoices.find((other) => other.status === 'draft');
  if (draft !== undefined) return refusal('HAS_DRAFT', `По проформата вече има чернова на фактура № ${draft.number}: довърши я или я изтрий.`);
  // A proforma may be invoiced in parts, an advance and then the rest (ЗДДС чл. 25, ал. 7): after an invoice the next
  // one starts with what is left of each treatment, and none is made when nothing is left.
  const issued = snapshot.invoices.filter((other) => other.status === 'issued' && other.sums?.currency === proforma.currency);
  if (issued.length === 0) return draftFrom(snapshot, proforma, { kind: 'invoice', basedOnDocumentId: proforma.id, lines: proforma.lines });
  const lines = remainderLines(invoiceableByTreatment(netsOf(proforma.lines), proforma.currency, issued), `Остатък по проформа № ${proforma.number}`);
  if (lines.length === 0) {
    return refusal('FULLY_INVOICED', `Проформа № ${proforma.number} е фактурирана изцяло с ${issued.length === 1 ? 'фактура' : 'фактури'} ${issued.map((other) => `№ ${other.number}`).join(', ')}.`);
  }
  return draftFrom(snapshot, proforma, { kind: 'invoice', basedOnDocumentId: proforma.id, lines });
}

const NOTE_KIND_WORDS: Readonly<Record<NoteKind, string>> = { credit_note: 'кредитно известие', debit_note: 'дебитно известие' };

// Only an issued document, with a reason. A note is to a valid invoice (ЗДДС чл. 115), so an invoice with an issued
// note waits for the note to be made void first.
function makeVoid(snapshot: DocumentSnapshot, action: Extract<DocumentAction, { type: 'void' }>): Voided | Refusal {
  const { document } = snapshot;
  if (document === null) return refusal('NOT_FOUND', NO_SUCH_DOCUMENT);
  if (document.status === 'draft') return refusal('NOT_ISSUED', 'Чернова не се анулира: изтрий я');
  if (document.status === 'void') return refusal('DOCUMENT_VOID', 'Документът вече е анулиран');
  const issuedNote = snapshot.notes.find((other) => other.status === 'issued' && isNote(other.kind));
  if (issuedNote !== undefined && isNote(issuedNote.kind)) {
    return refusal('HAS_ISSUED_NOTE', `Към фактурата има издадено ${NOTE_KIND_WORDS[issuedNote.kind]} № ${issuedNote.number}. Анулирай първо него.`);
  }
  // Without a debit note the credit notes to its invoice may take more than its base (ЗДДС чл. 115): they go first.
  if (document.kind === 'debit_note' && snapshot.corrected?.sums !== undefined) {
    const left = creditableByTreatment(snapshot.corrected.sums.byTreatment, snapshot.correctedNotes);
    const credit = snapshot.correctedNotes.find((other) => other.status === 'issued' && other.kind === 'credit_note');
    if ([...left.values()].some((netCents) => netCents < 0) && credit !== undefined) {
      return refusal(
        'HAS_ISSUED_NOTE',
        `Без дебитно известие № ${document.number} кредитните известия към фактура № ${snapshot.corrected.number} ще я намалят под нула. Анулирай първо кредитно известие № ${credit.number}.`,
      );
    }
  }
  const voidReason = action.reason.trim();
  if (voidReason === '') {
    return refusal('VALIDATION_FAILED', 'Има грешки във формата', { fields: [{ path: 'reason', code: 'REQUIRED', message: 'Напиши причината за анулирането' }] });
  }
  return { ok: true, voidReason };
}

/**
 * Why „Нов документ на негово място“ is not for this document, or null when it is: only a void document, not one that
 * fills a gap (nothing was ever issued with its number), and only while no document made in its place stands, a draft
 * or an issued one: the protocol of the voiding names one new document. After that one is deleted or made void
 * itself, another may be made.
 */
export function replacementRefusal(document: Pick<SnapshotDocument, 'status' | 'fillsGap'>, replacements: readonly LinkedDocument[]): Refusal | null {
  if (document.status !== 'void') return refusal('NOT_VOID', 'Нов документ се прави само на мястото на анулиран');
  if (document.fillsGap) return refusal('FILLS_GAP', 'Този документ запълва пропуск в номерацията: на негово място няма нов');
  const standing = replacements.find((other) => other.status !== 'void');
  if (standing !== undefined) {
    return refusal('ALREADY_REPLACED', `На мястото на този документ вече ${standing.status === 'draft' ? 'има чернова' : 'е издаден'} № ${standing.number}`);
  }
  return null;
}

// The wrong document is made void and a new one is issued (ЗДДС чл. 116, ал. 1): the new one starts with what the void
// one says and points to it. A void invoice that fills a gap says nothing.
function replacement(snapshot: DocumentSnapshot): NewDraft | Refusal {
  const voided = snapshot.document;
  if (voided === null) return refusal('NOT_FOUND', NO_SUCH_DOCUMENT);
  const refused = replacementRefusal(voided, snapshot.replacements);
  if (refused !== null) return refused;
  return draftFrom(snapshot, voided, {
    kind: voided.kind,
    orderReference: voided.orderReference,
    note: voided.note,
    reason: voided.reason,
    correctsDocumentId: voided.correctsDocumentId,
    basedOnDocumentId: voided.basedOnDocumentId,
    replacesDocumentId: voided.id,
    lines: voided.lines,
  });
}

/**
 * The rule of a sales document: what the action does to the document of the snapshot. A new draft; a change of a draft
 * (its counterparty with the VAT of its lines, its number, its currency, its sums); what remains before it can be issued; „Издай“
 * (only with nothing remaining: the snapshots of the two sides, the sums in its currency and in euro with the rate, the products to keep, the warning of a late
 * invoice); „Изтрий“ (only a draft); „Анулирай“ (only an issued document, with a reason, an invoice only without an
 * issued note); and the drafts made from another document: a note to an issued invoice, an invoice by an issued
 * proforma, a new document in the place of a void one.
 */
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(snapshot: DocumentSnapshot<C, I>, action: Extract<DocumentAction<C>, { type: 'newDraft' }>): NewDraft;
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(snapshot: DocumentSnapshot<C, I>, action: Extract<DocumentAction<C>, { type: 'change' }>): DraftChanged | Refusal;
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(snapshot: DocumentSnapshot<C, I>, action: Extract<DocumentAction<C>, { type: 'remaining' }>): Remaining | Refusal;
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(snapshot: DocumentSnapshot<C, I>, action: Extract<DocumentAction<C>, { type: 'issue' }>): Issued<C, I> | Refusal;
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(snapshot: DocumentSnapshot<C, I>, action: Extract<DocumentAction<C>, { type: 'remove' }>): Removed | Refusal;
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(snapshot: DocumentSnapshot<C, I>, action: Extract<DocumentAction<C>, { type: 'note' | 'invoiceByProforma' | 'replacement' }>): NewDraft | Refusal;
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(snapshot: DocumentSnapshot<C, I>, action: Extract<DocumentAction<C>, { type: 'void' }>): Voided | Refusal;
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(
  snapshot: DocumentSnapshot<C, I>,
  action: DocumentAction<C>,
): NewDraft | DraftChanged | Remaining | Issued<C, I> | Removed | Voided | Refusal {
  switch (action.type) {
    case 'newDraft':
      return newDraft(snapshot, action);
    case 'change':
      return change(snapshot, action);
    case 'remaining':
      return remaining(snapshot);
    case 'issue':
      return issue(snapshot);
    case 'remove':
      return remove(snapshot);
    case 'note':
      return note(snapshot, action);
    case 'invoiceByProforma':
      return invoiceByProforma(snapshot);
    case 'void':
      return makeVoid(snapshot, action);
    case 'replacement':
      return replacement(snapshot);
  }
}
