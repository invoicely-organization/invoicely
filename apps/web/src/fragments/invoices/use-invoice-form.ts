import { useEffect, useState } from 'react';
import type { FieldError } from '@invoicely/shared';
import { fieldId } from '../../components/form-field';
import { inDetails, isUntouched, type InvoiceLineValues, type InvoiceValues } from './invoice-values';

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
