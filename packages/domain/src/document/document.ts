import {
  ADD_A_LINE_MESSAGE,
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
  TAX_EVENT_AFTER_ISSUE_MESSAGE,
  type UnitCode,
  VAT_TREATMENT_NOT_ALLOWED_MESSAGE,
  counterpartyDataMissingMessage,
  alreadyIssuedMessage,
  bgDate,
  issuerDataMissingMessage,
  lateInvoiceMessage,
} from '@invoicely/shared';
import { type NumberWarning, changeNumber, issueDateRefusal, nextNumber } from '../numbering/index.ts';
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
  missingRecipientInvoiceData,
  treatmentProblems,
} from '../vat/index.ts';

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
  readonly lines: readonly DraftLine[];
}

export interface SnapshotDocument extends DraftFields {
  readonly status: IssuedDocumentStatus;
}

/** A VAT treatment the document may carry on the date of its tax event. */
export interface DocumentTreatment extends CounterpartyTreatment {
  readonly title: string;
  /** In basis points; null for a supply without a rate on the document. */
  readonly rateBp: number | null;
}

/** Another document of the sequence of the document: its number, its date and whether it is issued (a draft is not). */
export interface TakenNumber {
  readonly number: string;
  readonly issueDate: string | null;
  readonly issued: boolean;
}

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
 * of its tax event and today's day in Sofia. For a change the treatments are the ones of the date of the tax event the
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
   * fx): the rate depends on nothing else, so a note takes the one of its own date, not the one of its invoice. Null
   * for a document in euro and while there is no rate (a date in the future, rates not loaded yet).
   */
  readonly rate: DocumentRate | null;
  readonly today: string;
}

/** The fields of a draft as a change sends them; `number` null keeps the number of the draft. */
export interface DraftChange extends Omit<DraftFields, 'kind' | 'number'> {
  readonly number: string | null;
}

export type DocumentAction<C extends SnapshotCounterparty = SnapshotCounterparty> =
  /** „Фактура“: a new draft of this kind, paid to this bank account of the company. */
  | { readonly type: 'newDraft'; readonly kind: DocumentKind; readonly bankAccountId: string | null }
  /** The draft as it is typed now, with the counterparty it names as it is now; the snapshot holds the one before. */
  | { readonly type: 'change'; readonly fields: DraftChange; readonly counterparty: C | null }
  /** „Остава: …“. */
  | { readonly type: 'remaining' }
  | { readonly type: 'issue' }
  | { readonly type: 'remove' };

/** What stops a draft from being issued: the field it belongs to (counterparty, issuer, number, issueDate, taxEventDate, dueDate, currency, lines, or line-<place from 0>) and the text. */
export interface Problem {
  readonly field: string;
  readonly text: string;
}

export type RefusalCode = 'NOT_FOUND' | 'ALREADY_ISSUED' | 'VALIDATION_FAILED' | 'NOT_READY_TO_ISSUE';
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
export interface DraftChanged {
  readonly ok: true;
  readonly draft: DraftFields;
  readonly sums: DocumentSums;
  /** The new number fills a gap of the sequence. */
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
  readonly vatPeriod: string;
  readonly accountingPeriod: string;
  /** The lines typed with no product and not declined, one for each name. */
  readonly products: readonly ProductToSave[];
  readonly warnings: readonly IssueWarning[];
}
export interface Removed {
  readonly ok: true;
}

const DUE_DAYS = 14;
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

// A line as it was added, with nothing written in it: it follows the counterparty.
function isUntouched(line: DraftLine): boolean {
  return line.productId === null && isBlank(line.description) && line.unitPrice === null;
}

// The sums of the lines in `currency`, and in euro by `rate`, the rate of that currency the snapshot carries.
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

function newDraft(snapshot: DocumentSnapshot, action: Extract<DocumentAction, { type: 'newDraft' }>): NewDraft {
  const start = defaultTreatment(snapshot.treatments, null);
  const lines: DraftLine[] =
    start === undefined ? [] : [{ productId: null, description: '', unitCode: DEFAULT_UNIT, quantity: '1', unitPrice: null, vatTreatmentId: start.id, saveAsProduct: true }];
  return {
    ok: true,
    draft: {
      kind: action.kind,
      number: nextNumber(snapshot.sequence.map((other) => other.number)),
      counterpartyId: null,
      issueDate: snapshot.today,
      taxEventDate: snapshot.today,
      dueDate: addDays(snapshot.today, DUE_DAYS),
      currency: EURO,
      paymentMethod: 'bank_transfer',
      orderReference: null,
      bankAccountId: action.bankAccountId,
      note: null,
      lines,
    },
    sums: sumsOf(lines, snapshot.treatments, EURO, null),
  };
}

// The draft the action is about; a refusal when there is none or it is not a draft any more.
function draftOf(snapshot: DocumentSnapshot): SnapshotDocument | Refusal {
  const { document } = snapshot;
  if (document === null) return refusal('NOT_FOUND', 'Няма такъв документ');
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

  // The number: another one is taken only when the rule of the numbering lets it (ADR-0001).
  const number = next.number ?? before.number;
  if (number !== before.number) {
    const answer = changeNumber({ sequence: before.kind === 'proforma' ? 'proforma' : 'invoice', number, issueDate: next.issueDate, others: snapshot.sequence });
    if (!answer.ok) fields.push({ path: 'number', code: answer.code, message: answer.message });
    else if (answer.warning !== null) warnings.push(answer.warning);
  }

  // The lines follow a counterparty that changed: an untouched line and a line whose VAT is not for the new one start again.
  let lines = next.lines;
  if (next.counterpartyId !== before.counterpartyId) {
    const followed = lineTreatmentsFor(
      lines.map((line) => ({ vatTreatmentId: line.vatTreatmentId, untouched: isUntouched(line) })),
      snapshot.treatments,
      counterparty?.type ?? null,
    );
    lines = lines.map((line, index) => ({ ...line, vatTreatmentId: followed[index] ?? line.vatTreatmentId }));
  }

  const allowed = new Set(snapshot.treatments.map((treatment) => treatment.id));
  lines.forEach((line, index) => {
    if (!allowed.has(line.vatTreatmentId)) fields.push({ path: `lines.${index}.vatTreatmentId`, code: 'NOT_ALLOWED', message: VAT_TREATMENT_NOT_ALLOWED_MESSAGE });
  });
  if (fields.length > 0) return refusal('VALIDATION_FAILED', 'Има грешки във формата', { fields });

  const draft: DraftFields = { ...next, kind: before.kind, number, lines };
  return { ok: true, draft, sums: sumsOf(lines, snapshot.treatments, draft.currency, snapshot.rate), warnings };
}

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

  if (document.issueDate > snapshot.today) problems.push({ field: 'issueDate', text: 'Датата на издаване не може да е в бъдещето.' });
  if (document.taxEventDate > document.issueDate) problems.push({ field: 'taxEventDate', text: TAX_EVENT_AFTER_ISSUE_MESSAGE });
  if (document.dueDate !== null && document.dueDate < document.issueDate) problems.push({ field: 'dueDate', text: `${DUE_BEFORE_ISSUE_MESSAGE}.` });
  // The numbers of a sequence follow the dates: the date is between the dates of the issued numbers next to this one.
  const outOfOrder = issueDateRefusal({ number: document.number, issueDate: document.issueDate, others: snapshot.sequence.filter((other) => other.issued) });
  if (outOfOrder !== null) problems.push({ field: 'issueDate', text: outOfOrder.message });

  // The sums in euro are by the rate of the ECB for the date of the tax event: without it there are none to keep.
  if (document.currency !== EURO && snapshot.rate === null) {
    const date = bgDate(document.taxEventDate);
    problems.push({
      field: 'currency',
      text:
        document.taxEventDate > snapshot.today
          ? `ЕЦБ още няма курс за ${document.currency} за ${date}: данъчното събитие е в бъдещето.`
          : `Няма курс на ЕЦБ за ${document.currency} към ${date}. Опитай пак след малко.`,
    });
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
    if (!byId.has(line.vatTreatmentId)) say('това ДДС не е за фактура на тази дата.');
    for (const problem of ofTreatments.filter((found) => found.line === index)) {
      say(problem.code === 'VAT_NUMBER_REQUIRED' ? `„${problem.treatment.title}“ иска ДДС номер на контрагента.` : `„${problem.treatment.title}“ не е за този вид контрагент.`);
    }
  });
  return problems;
}

function warningsOf(document: SnapshotDocument): IssueWarning[] {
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
    sums: sumsOf(document.lines, snapshot.treatments, document.currency, snapshot.rate),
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
    sums: sumsOf(document.lines, snapshot.treatments, document.currency, snapshot.rate),
    vatPeriod: invoiceVatPeriod(document.issueDate, document.taxEventDate),
    accountingPeriod: invoiceAccountingPeriod(document.taxEventDate),
    products: productsOf(document.lines, snapshot.treatments),
    warnings: warningsOf(document),
  };
}

function remove(snapshot: DocumentSnapshot): Removed | Refusal {
  const document = draftOf(snapshot);
  return 'ok' in document ? document : { ok: true };
}

/**
 * The rule of a sales document: what the action does to the document of the snapshot. A new draft; a change of a draft
 * (its counterparty with the VAT of its lines, its number, its currency, its sums); what remains before it can be
 * issued; „Издай“ (only with nothing remaining: the snapshots of the two sides, the sums in its currency and in euro
 * with the rate, the products to keep, the warning of a late invoice); „Изтрий“ (only a draft).
 */
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(snapshot: DocumentSnapshot<C, I>, action: Extract<DocumentAction<C>, { type: 'newDraft' }>): NewDraft;
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(snapshot: DocumentSnapshot<C, I>, action: Extract<DocumentAction<C>, { type: 'change' }>): DraftChanged | Refusal;
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(snapshot: DocumentSnapshot<C, I>, action: Extract<DocumentAction<C>, { type: 'remaining' }>): Remaining | Refusal;
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(snapshot: DocumentSnapshot<C, I>, action: Extract<DocumentAction<C>, { type: 'issue' }>): Issued<C, I> | Refusal;
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(snapshot: DocumentSnapshot<C, I>, action: Extract<DocumentAction<C>, { type: 'remove' }>): Removed | Refusal;
export function decide<C extends SnapshotCounterparty, I extends IssuerInvoiceData>(
  snapshot: DocumentSnapshot<C, I>,
  action: DocumentAction<C>,
): NewDraft | DraftChanged | Remaining | Issued<C, I> | Removed | Refusal {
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
  }
}
