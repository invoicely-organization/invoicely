import { INVOICE_CURRENCY, type FieldError, type UnitCode, fieldErrorsOf, issuableInvoiceSchema, saveIssuedInvoiceSchema } from '@invoicely/shared';
import { unitPriceWithCents } from '../../helpers/money';
import type { PickedCounterparty } from '../counterparties/counterparty-picker';
import type { InvoiceDraft, IssuedInvoice } from '../../services/issued-invoices';
import type { Product } from '../../services/products';

// The values of the form „Нова фактура“ (INV-219) and what is made of them: the body of a draft by the contract, and
// the errors the form shows before it asks the server.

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
  /** „Фактура №“ as written (INV-226 К12–К16); empty: the next number, or the suggestion for the first invoice. */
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

/** A line as it was added, not touched since (INV-227 К10): no text, product or price, quantity 1, „бр.“. */
export function isUntouched(line: InvoiceLineValues): boolean {
  return line.product === null && line.description.trim() === '' && line.unitPrice === null && line.quantity === DEFAULT_QUANTITY && line.unitCode === DEFAULT_UNIT;
}

/** The lines of the form without the untouched ones (К10); all of them when none has anything in it. */
export function withoutUntouched(lines: readonly InvoiceLineValues[]): readonly InvoiceLineValues[] {
  const touched = lines.filter((line) => !isUntouched(line));
  return touched.length > 0 ? touched : lines;
}

/** A line takes its text, unit and price from the product chosen for it (INV-226 К11); they stay changeable. */
export function lineWithProduct(line: InvoiceLineValues, product: Product): InvoiceLineValues {
  return { ...line, product, description: product.name, unitCode: product.unitCode, unitPrice: product.defaultUnitPrice === null ? line.unitPrice : unitPriceWithCents(product.defaultUnitPrice) };
}

/** The text of a line typed (INV-226 К10): it stays the product chosen only while it is that product's name. */
export function lineWithText(line: InvoiceLineValues, description: string): InvoiceLineValues {
  return { ...line, description, product: line.product !== null && line.product.name === description ? line.product : null };
}

/** „Нова фактура“ as it opens: today's dates and one empty line with `lineTreatment` (INV-227 К7). */
export function newInvoiceValues(today: string, bankAccountId: string | null, requestedNumber: string, lineTreatment: string): InvoiceValues {
  return { counterparty: null, requestedNumber, issueDate: today, taxEventDate: today, dueDate: null, bankAccountId, note: '', lines: [emptyLine(lineTreatment)] };
}

/**
 * A saved draft as the values of the form; `products` are the products of its lines, by id. A draft without lines opens
 * with one empty line with `lineTreatment` (INV-227 К7).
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
 * untouched line is left out (INV-227 К10).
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

/** What „Издай“ checks (К10): the draft, and a lone untouched line in it, so the check says what it lacks under it. */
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

/** What stops „Издай“ (К8): no counterparty, no line, a line without a description or with a quantity of 0. */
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
