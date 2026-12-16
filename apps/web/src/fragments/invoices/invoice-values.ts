import {
  INVOICE_CURRENCY,
  type FieldError,
  type UnitCode,
  fieldErrorsOf,
  issuableInvoiceSchema,
  refusedNumberMessage,
  saveIssuedInvoiceSchema,
  sequenceNumberOf,
  skippedNumbers,
  startNumberSchema,
} from '@invoicely/shared';
import type { StatusTone } from '../../components/status-badge';
import { unitPriceWithCents } from '../../helpers/money';
import { t } from '../../i18n/t';
import type { CounterpartyType } from '../../services/counterparties';
import type { InvoiceDraft, InvoiceSums, IssuedInvoice, IssuedInvoiceRow } from '../../services/issued-invoices';
import type { Product, ProductKind } from '../../services/products';
import type { NumberSequence } from '../../services/sequences';
import type { VatTreatment } from '../../services/vat-treatments';
import type { PickedCounterparty } from '../counterparties/counterparty-picker';

// The rules of an invoice, with no screen in them (the money tests are in invoice-values.test.ts): the values of the
// form „Нова фактура“ and what is made of them, the body of a draft by the contract and the errors the form
// shows before it asks the server; the numbers of „Фактура №“; the VAT a line may carry and starts with for the client;
// the kind of product a typed line becomes; the rows of the sums under the lines and the status of an invoice.

/** A line of the form. `key` names it on the screen; the server never sees it. */
export interface InvoiceLineValues {
  readonly key: string;
  readonly product: Product | null;
  readonly description: string;
  readonly unitCode: UnitCode;
  // Decimals as text with a point, as the api takes them; null while the field is empty.
  readonly quantity: string | null;
  readonly unitPrice: string | null;
  readonly vatTreatmentId: string;
}

export interface InvoiceValues {
  readonly counterparty: PickedCounterparty | null;
  /** „Фактура №“ as written; empty: the next number, or the suggestion for the first invoice. */
  readonly requestedNumber: string;
  readonly issueDate: string | null;
  readonly taxEventDate: string | null;
  readonly dueDate: string | null;
  readonly bankAccountId: string | null;
  readonly note: string;
  readonly lines: readonly InvoiceLineValues[];
}

const DEFAULT_UNIT: UnitCode = 'H87';
const DEFAULT_QUANTITY = '1';

let lastKey = 0;
function nextKey(): string {
  lastKey += 1;
  return `line-${lastKey}`;
}

export function emptyLine(vatTreatmentId: string): InvoiceLineValues {
  return { key: nextKey(), product: null, description: '', unitCode: DEFAULT_UNIT, quantity: DEFAULT_QUANTITY, unitPrice: null, vatTreatmentId };
}

/** A line as it was added, not touched since: no text, product or price, quantity 1, „бр.“. */
export function isUntouched(line: InvoiceLineValues): boolean {
  return line.product === null && line.description.trim() === '' && line.unitPrice === null && line.quantity === DEFAULT_QUANTITY && line.unitCode === DEFAULT_UNIT;
}

/** The lines of the form without the untouched ones; all of them when none has anything in it. */
export function withoutUntouched(lines: readonly InvoiceLineValues[]): readonly InvoiceLineValues[] {
  const touched = lines.filter((line) => !isUntouched(line));
  return touched.length > 0 ? touched : lines;
}

/** A line takes its text, unit and price from the product chosen for it; they stay changeable. */
export function lineWithProduct(line: InvoiceLineValues, product: Product): InvoiceLineValues {
  return { ...line, product, description: product.name, unitCode: product.unitCode, unitPrice: product.defaultUnitPrice === null ? line.unitPrice : unitPriceWithCents(product.defaultUnitPrice) };
}

/** The text of a line typed: it stays the product chosen only while it is that product's name. */
export function lineWithText(line: InvoiceLineValues, description: string): InvoiceLineValues {
  return { ...line, description, product: line.product !== null && line.product.name === description ? line.product : null };
}

/** „Нова фактура“ as it opens: today's dates and one empty line with `lineTreatment`. */
export function newInvoiceValues(today: string, bankAccountId: string | null, requestedNumber: string, lineTreatment: string): InvoiceValues {
  return { counterparty: null, requestedNumber, issueDate: today, taxEventDate: today, dueDate: null, bankAccountId, note: '', lines: [emptyLine(lineTreatment)] };
}

/**
 * A saved draft as the values of the form; `products` are the products of its lines, by id. A draft without lines opens
 * with one empty line with `lineTreatment`.
 */
export function valuesOfInvoice(invoice: IssuedInvoice, products: ReadonlyMap<string, Product>, lineTreatment: string): InvoiceValues {
  const { counterparty, counterpartyId } = invoice;
  return {
    counterparty:
      counterparty === null || counterpartyId === null
        ? null
        : { id: counterpartyId, name: counterparty.name, identifier: counterparty.vatNumber ?? counterparty.eik },
    requestedNumber: invoice.requestedNumber ?? '',
    issueDate: invoice.issueDate,
    taxEventDate: invoice.taxEventDate,
    dueDate: invoice.dueDate,
    bankAccountId: invoice.bankAccountId,
    note: invoice.note ?? '',
    lines:
      invoice.lines.length === 0
        ? [emptyLine(lineTreatment)]
        : invoice.lines.map((line) => ({
            key: nextKey(),
            product: line.productId === null ? null : (products.get(line.productId) ?? null),
            description: line.description,
            unitCode: line.unitCode,
            quantity: line.quantity,
            unitPrice: unitPriceWithCents(line.unitPrice),
            vatTreatmentId: line.vatTreatmentId,
          })),
  };
}

function lineBodyOf(line: InvoiceLineValues): InvoiceDraft['lines'][number] {
  return {
    productId: line.product?.id ?? null,
    description: line.description,
    unitCode: line.unitCode,
    quantity: line.quantity ?? '',
    unitPrice: line.unitPrice ?? '',
    vatTreatmentId: line.vatTreatmentId,
  };
}

/**
 * The values as the body of a draft. A field left empty goes as it is: the schema of the contract names it. An
 * untouched line is left out.
 */
export function draftOf(values: InvoiceValues): InvoiceDraft {
  return {
    counterpartyId: values.counterparty?.id ?? null,
    requestedNumber: values.requestedNumber.trim() === '' ? null : values.requestedNumber.trim(),
    issueDate: values.issueDate ?? '',
    taxEventDate: values.taxEventDate ?? '',
    dueDate: values.dueDate,
    currency: INVOICE_CURRENCY,
    bankAccountId: values.bankAccountId,
    note: values.note.trim() === '' ? null : values.note,
    lines: values.lines.filter((line) => !isUntouched(line)).map(lineBodyOf),
  };
}

/** What „Издай“ checks: the draft, and a lone untouched line in it, so the check says what it lacks under it. */
export function issueCheckOf(values: InvoiceValues): InvoiceDraft {
  const draft = draftOf(values);
  const lone = values.lines[0];
  return draft.lines.length === 0 && lone !== undefined ? { ...draft, lines: [lineBodyOf(lone)] } : draft;
}

/** What stops a draft from being saved: the errors of the contract for it, by field. */
export function draftErrors(draft: InvoiceDraft): readonly FieldError[] {
  const parsed = saveIssuedInvoiceSchema.safeParse(draft);
  return parsed.success ? [] : fieldErrorsOf(saveIssuedInvoiceSchema, parsed.error.issues, draft);
}

/** What stops „Издай“: no counterparty, no line, a line without a description or with a quantity of 0. */
export function issueErrors(draft: InvoiceDraft): readonly FieldError[] {
  const parsed = issuableInvoiceSchema.safeParse(draft);
  return parsed.success ? [] : fieldErrorsOf(issuableInvoiceSchema, parsed.error.issues, draft);
}

/** The fields the collapsed details hide: an error of one of them opens the details. */
export function inDetails(path: string): boolean {
  return ['issueDate', 'taxEventDate', 'dueDate', 'bankAccountId', 'note', 'currency'].includes(path);
}

/** The draft the sums are asked for while the form is typed: an empty quantity or price counts as 0. */
export function previewDraftOf(draft: InvoiceDraft): InvoiceDraft {
  return { ...draft, lines: draft.lines.map((line) => ({ ...line, quantity: line.quantity === '' ? '0' : line.quantity, unitPrice: line.unitPrice === '' ? '0' : line.unitPrice })) };
}

// „Фактура №“.

/** The sequence of the invoices as „Фактура №“ needs it. */
export interface InvoiceNumbering {
  /** The sequence has its start: the first invoice or „Номерация“ set it. */
  readonly started: boolean;
  readonly lastNumber: string | null;
  /** The next number of a started sequence; null before the start. */
  readonly nextNumber: string | null;
  /** What the server proposes for the first invoice (at least 0000000001); null once started. */
  readonly suggested: string | null;
}

/** What „Фактура №“ says under itself for what is written in it. */
export type NumberState =
  /** Empty before the first invoice: the suggestion is the placeholder. */
  | { readonly kind: 'first'; readonly suggested: string }
  /** Not a number of 1 to 10 digits above 0: the contract says it at „Издай“. */
  | { readonly kind: 'invalid' }
  /** Issued already or before the last. */
  | { readonly kind: 'refused'; readonly message: string }
  /** A jump forward: the numbers left out and the next one in order. */
  | { readonly kind: 'skip'; readonly number: string; readonly from: string; readonly to: string; readonly next: string }
  /** The number the invoice will take. */
  | { readonly kind: 'ok'; readonly number: string };

export function numberingOf(sequence: NumberSequence | undefined): InvoiceNumbering {
  return {
    started: sequence !== undefined && sequence.startNumberSetAt !== null,
    lastNumber: sequence?.lastNumber ?? null,
    nextNumber: sequence?.nextNumber ?? null,
    suggested: sequence?.suggestedStartNumber ?? null,
  };
}

/** „Фактура №“ of a new invoice: the next number once the sequence is started, else empty. */
export function initialNumber(numbering: InvoiceNumbering): string {
  return numbering.started ? (numbering.nextNumber ?? '') : '';
}

// The first number the sequence can give now: the next one, or before the start the suggestion.
function firstFree(numbering: InvoiceNumbering): string {
  return (numbering.started ? numbering.nextNumber : numbering.suggested) ?? sequenceNumberOf('1');
}

export function numberStateOf(numbering: InvoiceNumbering, typed: string): NumberState {
  // Emptied in a started sequence, the field is the next number.
  const text = typed.trim() === '' && numbering.started ? (numbering.nextNumber ?? '') : typed.trim();
  if (text === '') return { kind: 'first', suggested: firstFree(numbering) };
  if (!startNumberSchema.safeParse(text).success) return { kind: 'invalid' };
  const refusal = refusedNumberMessage(numbering.lastNumber, firstFree(numbering), text);
  if (refusal !== null) return { kind: 'refused', message: refusal };
  const number = sequenceNumberOf(text);
  // Before the start there is nothing to leave out: the first invoice sets where the numbers begin.
  const skipped = numbering.started ? skippedNumbers(numbering.nextNumber, text) : null;
  if (skipped !== null && numbering.nextNumber !== null) return { kind: 'skip', number, ...skipped, next: numbering.nextNumber };
  return { kind: 'ok', number };
}

/** The number „Издай“ asks about: the one written, else the next, else the suggestion. */
export function numberToIssue(numbering: InvoiceNumbering, typed: string): string {
  const text = typed.trim();
  return startNumberSchema.safeParse(text).success ? sequenceNumberOf(text) : firstFree(numbering);
}

// The VAT of the lines by the client. The rules are of the api (packages/domain): it says for which kinds of
// counterparty a treatment is (`counterpartyTypes`) and whose new line starts with it (`startsFor`); here they are read.

// Before a counterparty is chosen the lines are those of a sale to a company of Bulgaria.
const NO_COUNTERPARTY: CounterpartyType = 'bg_company';

/** The treatment the note under the lines offers for goods sold outside the EU. */
export const EXPORT_GOODS_TREATMENT = 'sale_export_goods';

/** The treatments the choice of the VAT of a line shows for this kind of counterparty. */
export function treatmentsFor(treatments: readonly VatTreatment[], type: CounterpartyType | null): readonly VatTreatment[] {
  return treatments.filter((treatment) => treatment.counterpartyTypes.includes(type ?? NO_COUNTERPARTY));
}

/** The treatment a new line of an invoice for this kind of counterparty starts with. */
export function lineTreatmentOf(treatments: readonly VatTreatment[], type: CounterpartyType | null): VatTreatment | undefined {
  return treatments.find((treatment) => treatment.startsFor.includes(type ?? NO_COUNTERPARTY)) ?? treatmentsFor(treatments, type)[0];
}

/**
 * The lines after the counterparty becomes one of this kind: an untouched line takes the treatment a line starts with.
 * When the counterparty was `changed` by the person, so does a line whose treatment is not for the new one; a draft as
 * it opens keeps what its lines carry.
 */
export function linesForCounterparty(
  lines: readonly InvoiceLineValues[],
  treatments: readonly VatTreatment[],
  type: CounterpartyType | null,
  changed: boolean,
): readonly InvoiceLineValues[] {
  const start = lineTreatmentOf(treatments, type)?.id;
  if (start === undefined) return lines;
  const offered = new Set(treatmentsFor(treatments, type).map((treatment) => treatment.id));
  return lines.map((line) => (isUntouched(line) || (changed && !offered.has(line.vatTreatmentId)) ? { ...line, vatTreatmentId: start } : line));
}

// The product a line typed with no product becomes at „Издай“.

// The units of time: a line sold by the hour, day, month or year is a service.
const SERVICE_UNITS: readonly UnitCode[] = ['HUR', 'DAY', 'MON', 'ANN'];
// The treatments that say what is sold: the export of goods, and the services to a business abroad.
const GOODS_TREATMENTS: readonly string[] = [EXPORT_GOODS_TREATMENT];
const SERVICE_TREATMENTS: readonly string[] = ['sale_eu_services', 'sale_non_eu_services'];

/**
 * Whether a line typed with no product is goods or a service (a product must be one): its VAT says it when it
 * is the export of goods or a service abroad; else a unit of time is a service and any other unit goods. The kind can
 * be changed in „Продукти и услуги“.
 */
export function productKindOfLine(line: Pick<InvoiceLineValues, 'unitCode'>, treatment: Pick<VatTreatment, 'code'> | undefined): ProductKind {
  if (treatment !== undefined && GOODS_TREATMENTS.includes(treatment.code)) return 'goods';
  if (treatment !== undefined && SERVICE_TREATMENTS.includes(treatment.code)) return 'service';
  return SERVICE_UNITS.includes(line.unitCode) ? 'service' : 'goods';
}

/** A row of the sums under the lines: its name and its sum in cents. */
export interface TotalsRow {
  readonly key: string;
  readonly label: string;
  readonly cents: number;
}

/**
 * The rows of the sums under the lines (ADR-0006): the base of each VAT treatment, „Основа 20%“ for a plain rate and
 * the title of the treatment for a supply with a ground; under it the VAT of a rate above 0, „ДДС 20%“; and the whole
 * VAT last. The VAT is of the treatment, never of a line.
 */
export function totalsRowsOf(sums: Pick<InvoiceSums, 'vatCents' | 'vatBreakdown'>): readonly TotalsRow[] {
  const rows: TotalsRow[] = [];
  for (const row of sums.vatBreakdown) {
    const plainRate = row.vatRateBp !== null && row.legalBasis === null;
    rows.push({ key: `${row.vatTreatmentId}-base`, label: plainRate ? t('invoices.totals.base', { rate: row.title }) : row.title, cents: row.netCents });
    if (row.vatRateBp !== null && row.vatRateBp > 0) rows.push({ key: `${row.vatTreatmentId}-vat`, label: t('invoices.totals.vat', { rate: row.title }), cents: row.vatCents });
  }
  rows.push({ key: 'vat-total', label: t('invoices.totals.vatTotal'), cents: sums.vatCents });
  return rows;
}

/** The grounds the document carries no VAT by, each once, in the order of its treatments. */
export function groundsOf(vatBreakdown: InvoiceSums['vatBreakdown']): readonly string[] {
  return [...new Set(vatBreakdown.flatMap((row) => (row.legalBasis === null ? [] : [row.legalBasis])))];
}

const TONE: Readonly<Record<IssuedInvoiceRow['status'], StatusTone>> = { draft: 'neutral', issued: 'success', void: 'error' };

/** The badge of an invoice by its status: „чернова“ grey, „издадена“ green, „анулирана“ red. */
export function invoiceStatusBadge(status: IssuedInvoiceRow['status']): { readonly tone: StatusTone; readonly label: string } {
  return { tone: TONE[status], label: t(`invoices.status.${status}`) };
}
