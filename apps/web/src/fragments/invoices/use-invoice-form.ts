import { useEffect, useState } from 'react';
import { INVOICE_CURRENCY, PRODUCT_NAME_MAX_LENGTH, type FieldError } from '@invoicely/shared';
import { fieldId } from '../../components/form-field';
import { ApiError } from '../../helpers/api-error';
import { todaySofia } from '../../helpers/date';
import { useBankAccounts, type BankAccount } from '../../services/bank-accounts';
import { useCompany } from '../../services/companies';
import { createProduct, getNextProductCode } from '../../services/generated';
import { findProductNamed, type Product, type ProductKind } from '../../services/products';
import { useSequences } from '../../services/sequences';
import { useVatTreatments, type VatTreatment } from '../../services/vat-treatments';
import { isNoAccess } from '../company/company-no-access';
import {
  inDetails,
  isUntouched,
  numberingOf,
  productKindOfLine,
  type InvoiceLineValues,
  type InvoiceNumbering,
  type InvoiceValues,
} from './invoice-values';

// The state of the form „Нова фактура“ and of a draft: the data it needs before it is drawn, the values with the
// errors by field, and the products „Издай“ writes for the lines typed with no product.

/** `companyName` is the muted line under the title; it comes before the rest is ready. */
export type InvoiceFormData =
  | { readonly state: 'no-access' | 'loading'; readonly companyName?: string | undefined }
  | { readonly state: 'error'; readonly companyName?: string | undefined; readonly retry: () => void }
  | {
      readonly state: 'ready';
      readonly companyName: string;
      readonly bankAccounts: readonly BankAccount[];
      readonly treatments: readonly VatTreatment[];
      readonly numbering: InvoiceNumbering;
    };

// What „Нова фактура“ and a draft need before the form is drawn: the company (its name and the access), its bank
// bank accounts in the currency of an invoice, what an invoice may carry on `date`, and the sequence of the invoices,
// read anew when the cache holds an old one: „Фактура №“ is filled from it (INV-226 К14), and the next number of before
// an invoice issued a moment ago would be refused. Once the form is drawn, a later refresh does not take it away.
export function useInvoiceFormData(companyId: string, date: string = todaySofia()): InvoiceFormData {
  const company = useCompany(companyId);
  const bankAccounts = useBankAccounts(companyId);
  const treatments = useVatTreatments(companyId, 'invoice', date);
  const sequences = useSequences(companyId);
  const all = [company, bankAccounts, treatments, sequences];
  const [numberingRead, setNumberingRead] = useState(false);
  const numberingCurrent = numberingRead || !sequences.isFetching || sequences.isFetchedAfterMount;
  useEffect(() => {
    if (numberingCurrent && sequences.data !== undefined) setNumberingRead(true);
  }, [numberingCurrent, sequences.data]);

  if (all.some((query) => isNoAccess(query.error))) return { state: 'no-access' };
  if (company.data !== undefined && bankAccounts.data !== undefined && treatments.data !== undefined && sequences.data !== undefined && numberingCurrent) {
    return {
      state: 'ready',
      companyName: company.data.name,
      bankAccounts: bankAccounts.data.items.filter((account) => account.currency === INVOICE_CURRENCY),
      treatments: treatments.data.items,
      numbering: numberingOf(sequences.data.items.find((sequence) => sequence.kind === 'invoice')),
    };
  }
  if (all.some((query) => query.isError)) {
    return { state: 'error', companyName: company.data?.name, retry: () => all.filter((query) => query.isError).forEach((query) => void query.refetch()) };
  }
  return { state: 'loading', companyName: company.data?.name };
}

type HeadField = Exclude<keyof InvoiceValues, 'lines'>;
type LineField = Exclude<keyof InvoiceLineValues, 'key'>;

// The name of the field of the contract a value of the form goes into: an error of the api comes by it.
const HEAD_PATH: Readonly<Record<HeadField, string>> = {
  counterparty: 'counterpartyId',
  requestedNumber: 'requestedNumber',
  issueDate: 'issueDate',
  taxEventDate: 'taxEventDate',
  dueDate: 'dueDate',
  bankAccountId: 'bankAccountId',
  note: 'note',
};
const LINE_PATH: Readonly<Record<LineField, string>> = {
  product: 'productId',
  description: 'description',
  unitCode: 'unitCode',
  quantity: 'quantity',
  unitPrice: 'unitPrice',
  vatTreatmentId: 'vatTreatmentId',
};

export const LINES_PATH = 'lines';
export const linePath = (index: number, field: LineField): string => `${LINES_PATH}.${index}.${LINE_PATH[field]}`;
export const headPath = (field: HeadField): string => HEAD_PATH[field];

export interface InvoiceForm {
  readonly values: InvoiceValues;
  /** The text under each wrong field, by the path of the field in the contract ("lines.0.quantity"). */
  readonly errors: Readonly<Partial<Record<string, string>>>;
  /** The dates, the currency, the bank account and the note are shown. */
  readonly detailsOpen: boolean;
  readonly setDetailsOpen: (open: boolean) => void;
  readonly set: <K extends HeadField>(field: K, value: InvoiceValues[K]) => void;
  readonly setLine: (index: number, changes: Partial<Omit<InvoiceLineValues, 'key'>>) => void;
  readonly addLine: (line: InvoiceLineValues) => void;
  readonly removeLine: (index: number) => void;
  /** The lines in place of all of them (INV-227 К10: the untouched ones left out); the errors of the lines go. */
  readonly setLines: (lines: readonly InvoiceLineValues[]) => void;
  /**
   * Every line with the treatment `from`, and every untouched line (INV-227 К7), takes `to`: the VAT follows the client
   * (INV-226 К6). `from` is null the first time the client is known.
   */
  readonly replaceTreatment: (from: string | null, to: string) => void;
  /** Each error under its field and the focus on the first wrong one (ADR-001 §11); the details open when it is there. */
  readonly showErrors: (fields: readonly FieldError[]) => void;
  readonly clearErrors: () => void;
}

function without(errors: InvoiceForm['errors'], gone: (path: string) => boolean): InvoiceForm['errors'] {
  return Object.fromEntries(Object.entries(errors).filter(([path]) => !gone(path)));
}

// The state of the form „Нова фактура“ (INV-219): the values, the errors by field and whether the details are open.
// A value typed again takes the error of its field away.
export function useInvoiceForm(initial: InvoiceValues): InvoiceForm {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<InvoiceForm['errors']>({});
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [focusOn, setFocusOn] = useState<string | null>(null);

  // After the errors are drawn (and the details with them), so the field is on the page.
  useEffect(() => {
    if (focusOn === null) return;
    document.getElementById(fieldId(focusOn))?.focus();
    setFocusOn(null);
  }, [focusOn]);

  return {
    values,
    errors,
    detailsOpen,
    setDetailsOpen,
    set: (field, value) => {
      setValues((prev) => ({ ...prev, [field]: value }));
      setErrors((prev) => without(prev, (path) => path === HEAD_PATH[field]));
    },
    setLine: (index, changes) => {
      setValues((prev) => ({ ...prev, lines: prev.lines.map((line, i) => (i === index ? { ...line, ...changes } : line)) }));
      const changed = new Set(
        Object.entries(LINE_PATH)
          .filter(([field]) => field in changes)
          .map(([, path]) => `${LINES_PATH}.${index}.${path}`),
      );
      setErrors((prev) => without(prev, (path) => changed.has(path)));
    },
    addLine: (line) => {
      setValues((prev) => ({ ...prev, lines: [...prev.lines, line] }));
      setErrors((prev) => without(prev, (path) => path === LINES_PATH));
    },
    removeLine: (index) => {
      setValues((prev) => ({ ...prev, lines: prev.lines.filter((_line, i) => i !== index) }));
      // The errors are by the place of a line, and the places after the removed one have moved.
      setErrors((prev) => without(prev, (path) => path.startsWith(`${LINES_PATH}.`)));
    },
    setLines: (lines) => {
      setValues((prev) => ({ ...prev, lines }));
      setErrors((prev) => without(prev, (path) => path.startsWith(`${LINES_PATH}.`)));
    },
    replaceTreatment: (from, to) =>
      setValues((prev) => ({
        ...prev,
        lines: prev.lines.map((line) => (line.vatTreatmentId === from || isUntouched(line) ? { ...line, vatTreatmentId: to } : line)),
      })),
    showErrors: (fields) => {
      setErrors(Object.fromEntries(fields.map((field) => [field.path, field.message])));
      if (fields.some((field) => inDetails(field.path))) setDetailsOpen(true);
      setFocusOn(fields[0]?.path ?? null);
    },
    clearErrors: () => setErrors({}),
  };
}

// Another user may take the next code between the ask and the write (409 PRODUCT_CODE_EXISTS): it is asked again.
const CODE_TRIES = 3;

async function newProductOf(companyId: string, line: InvoiceLineValues, kind: ProductKind): Promise<Product> {
  for (let attempt = 1; ; attempt += 1) {
    const { code } = await getNextProductCode(companyId);
    try {
      return await createProduct(
        companyId,
        { code, name: line.description.trim(), kind, unitCode: line.unitCode, ...(line.unitPrice === null ? {} : { defaultUnitPrice: line.unitPrice }) },
        // A new key for each code: a retry after an unknown answer finds the product by its name before it gets here.
        { 'Idempotency-Key': crypto.randomUUID() },
      );
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'PRODUCT_CODE_EXISTS') || attempt >= CODE_TRIES) throw error;
    }
  }
}

/**
 * „Издай“ keeps what was sold (INV-226 К10): every line typed with no product becomes a product of „Продукти и услуги“
 * with its unit and price, unless a product of that name is there already. The lines come back with the new products,
 * so the invoice is issued with them. A text longer than the name of a product stays only the text of its line.
 */
export async function linesWithProducts(
  companyId: string,
  lines: readonly InvoiceLineValues[],
  treatments: readonly VatTreatment[],
): Promise<InvoiceLineValues[]> {
  const out: InvoiceLineValues[] = [];
  for (const line of lines) {
    const name = line.description.trim();
    if (line.product !== null || name === '' || name.length > PRODUCT_NAME_MAX_LENGTH || (await findProductNamed(companyId, name)) !== undefined) {
      out.push(line);
      continue;
    }
    const kind = productKindOfLine(line, treatments.find((treatment) => treatment.id === line.vatTreatmentId));
    out.push({ ...line, product: await newProductOf(companyId, line, kind) });
  }
  return out;
}
