import { INVOICE_CURRENCY, type FieldError, type UnitCode, fieldErrorsOf, issuableInvoiceSchema, saveIssuedInvoiceSchema } from '@invoicely/shared';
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

const PRICE = /^(\d+)(?:\.(\d+))?$/;

/** A price as its field shows it, with the cents: "200" is "200.00", "0.125" stays. */
export function priceWithCents(price: string): string {
  const match = PRICE.exec(price);
  if (match === null) return price;
  return `${match[1] ?? ''}.${(match[2] ?? '').padEnd(2, '0')}`;
}

export function emptyLine(vatTreatmentId: string): InvoiceLineValues {
  return { key: nextKey(), product: null, description: '', unitCode: DEFAULT_UNIT, quantity: DEFAULT_QUANTITY, unitPrice: null, vatTreatmentId };
}

/** A line takes its description, unit and price from the product chosen for it. */
export function lineWithProduct(line: InvoiceLineValues, product: Product | null): InvoiceLineValues {
  if (product === null) return { ...line, product: null };
  return { ...line, product, description: product.name, unitCode: product.unitCode, unitPrice: product.defaultUnitPrice === null ? line.unitPrice : priceWithCents(product.defaultUnitPrice) };
}

export function newInvoiceValues(today: string, bankAccountId: string | null): InvoiceValues {
  return { counterparty: null, issueDate: today, taxEventDate: today, dueDate: null, bankAccountId, note: '', lines: [] };
}

/** A saved draft as the values of the form; `products` are the products of its lines, by id. */
export function valuesOfInvoice(invoice: IssuedInvoice, products: ReadonlyMap<string, Product>): InvoiceValues {
  const { counterparty, counterpartyId } = invoice;
  return {
    counterparty:
      counterparty === null || counterpartyId === null
        ? null
        : { id: counterpartyId, name: counterparty.name, identifier: counterparty.vatNumber ?? counterparty.eik },
    issueDate: invoice.issueDate,
    taxEventDate: invoice.taxEventDate,
    dueDate: invoice.dueDate,
    bankAccountId: invoice.bankAccountId,
    note: invoice.note ?? '',
    lines: invoice.lines.map((line) => ({
      key: nextKey(),
      product: line.productId === null ? null : (products.get(line.productId) ?? null),
      description: line.description,
      unitCode: line.unitCode,
      quantity: line.quantity,
      unitPrice: priceWithCents(line.unitPrice),
      vatTreatmentId: line.vatTreatmentId,
    })),
  };
}

/** The values as the body of a draft. A field left empty goes as it is: the schema of the contract names it. */
export function draftOf(values: InvoiceValues): InvoiceDraft {
  return {
    counterpartyId: values.counterparty?.id ?? null,
    issueDate: values.issueDate ?? '',
    taxEventDate: values.taxEventDate ?? '',
    dueDate: values.dueDate,
    currency: INVOICE_CURRENCY,
    bankAccountId: values.bankAccountId,
    note: values.note.trim() === '' ? null : values.note,
    lines: values.lines.map((line) => ({
      productId: line.product?.id ?? null,
      description: line.description,
      unitCode: line.unitCode,
      quantity: line.quantity ?? '',
      unitPrice: line.unitPrice ?? '',
      vatTreatmentId: line.vatTreatmentId,
    })),
  };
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
  return ['issueDate', 'taxEventDate', 'dueDate', 'bankAccountId', 'note', 'currency'].includes(path) || /^lines\.\d+\.(description|unitCode)$/.test(path);
}

/** The draft the sums are asked for while the form is typed: an empty quantity or price counts as 0. */
export function previewDraftOf(draft: InvoiceDraft): InvoiceDraft {
  return { ...draft, lines: draft.lines.map((line) => ({ ...line, quantity: line.quantity === '' ? '0' : line.quantity, unitPrice: line.unitPrice === '' ? '0' : line.unitPrice })) };
}
