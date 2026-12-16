import {
  INVOICE_CURRENCY,
  type FieldError,
  type UnitCode,
  fieldErrorsOf,
  issuableInvoiceSchema,
  saveIssuedInvoiceSchema,
} from '@invoicely/shared';
import type { StatusTone } from '../../components/status-badge';
import { unitPriceWithCents } from '../../helpers/money';
import { t } from '../../i18n/t';
import type { CounterpartyType } from '../../services/counterparties';
import type { InvoiceDraft, InvoiceSums, IssuedInvoice, IssuedInvoiceRow } from '../../services/issued-invoices';
import type { Product, ProductKind } from '../../services/products';
import type { VatTreatment } from '../../services/vat-treatments';
import type { PickedCounterparty } from '../counterparties/counterparty-picker';

// The rules of an invoice, with no screen in them (the money tests are in invoice-values.test.ts): the values of the
// form „Нова фактура“ and what is made of them, the body of a draft by the contract and the errors the form
// shows before it asks the server; the number of „Фактура №“; the VAT a line starts with for the client; the kind of
// product a typed line becomes; the names of the rows of the VAT and of the status of an invoice.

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
  /** „Фактура №“ as written: the number of the draft, ten digits (ADR-0001). */
  readonly number: string;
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

/** A draft as it opens with nothing written in it: today's dates and one empty line with `lineTreatment`. */
export function newInvoiceValues(today: string, bankAccountId: string | null, number: string, lineTreatment: string): InvoiceValues {
  return { counterparty: null, number, issueDate: today, taxEventDate: today, dueDate: null, bankAccountId, note: '', lines: [emptyLine(lineTreatment)] };
}

/**
 * The draft „Нова фактура“ makes at once: today's dates and the bank account of the company. It has no number written:
 * the api gives it the largest number of the sequence plus one.
 */
export function newDraftOf(today: string, bankAccountId: string | null): InvoiceDraft {
  return { counterpartyId: null, number: null, issueDate: today, taxEventDate: today, dueDate: null, currency: INVOICE_CURRENCY, bankAccountId, note: null, lines: [] };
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
    number: invoice.number,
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
    number: values.number.trim(),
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

/**
 * Whether „Ако си издавал в друга програма, смени го на следващия номер“ stands under „Фактура №“: the draft is the
 * first document of an empty sequence and the first number is still written in it.
 */
export function showsFirstNumberHint(invoice: Pick<IssuedInvoice, 'number' | 'startsSequence'>, typed: string): boolean {
  return invoice.startsSequence && typed.trim() === invoice.number;
}

// The VAT of the lines by the client.

/** Who the invoice is for, as far as the VAT of its lines goes. */
export type PartyKind = 'domestic' | 'eu_vat' | 'non_eu';

// The treatment a line starts with for a client of the EU with a VAT number and for one outside the EU (ЗДДС чл. 21,
// ал. 2: the place of a service to a business is where the client is). The codes are of the reference table
// `vat_treatments`.
const PARTY_TREATMENT: Readonly<Record<Exclude<PartyKind, 'domestic'>, string>> = {
  eu_vat: 'sale_eu_services',
  non_eu: 'sale_non_eu_services',
};
/** The treatment the note under the lines offers for goods sold outside the EU. */
export const EXPORT_GOODS_TREATMENT = 'sale_export_goods';

export function partyKindOf(type: CounterpartyType, vatNumber: string | null): PartyKind {
  if (type === 'non_eu_company') return 'non_eu';
  if (type === 'eu_company' && vatNumber !== null && vatNumber.trim() !== '') return 'eu_vat';
  return 'domestic';
}

/** The treatment a line of an invoice for this client starts with: the first one of the date, unless the client asks for another. */
export function lineTreatmentOf(treatments: readonly VatTreatment[], kind: PartyKind): VatTreatment | undefined {
  const fallback = treatments[0];
  if (kind === 'domestic') return fallback;
  return treatments.find((treatment) => treatment.code === PARTY_TREATMENT[kind]) ?? fallback;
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

/**
 * The name of a row of the VAT by rate: „ДДС 20%“; a supply without VAT by its ground, „Без ДДС, чл. 21, ал. 2 ЗДДС“,
 * or by its treatment when it has none.
 */
export function vatRowLabel(row: InvoiceSums['vatBreakdown'][number]): string {
  if (row.vatRateBp !== null) return t('invoices.totals.vat', { rate: row.title });
  return row.legalBasis === null ? row.title : t('invoices.totals.noVat', { basis: row.legalBasis });
}

const TONE: Readonly<Record<IssuedInvoiceRow['status'], StatusTone>> = { draft: 'neutral', issued: 'success', void: 'error' };

/** The badge of an invoice by its status: „чернова“ grey, „издадена“ green, „анулирана“ red. */
export function invoiceStatusBadge(status: IssuedInvoiceRow['status']): { readonly tone: StatusTone; readonly label: string } {
  return { tone: TONE[status], label: t(`invoices.status.${status}`) };
}
