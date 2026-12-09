import { daysBetween, type LocalDate, type YearMonth } from '../calendar/index.ts';
import { lineNetCents, sumCents, vatCentsOf } from '../money/index.ts';

// The rules of an issued invoice that need no database (INV-219): its sums, the term of чл. 113, ал. 4 ЗДДС, its VAT
// month and the data of the recipient it carries.

export interface InvoiceLineInput {
  // Decimals as text, up to 4 digits after the point (ADR-003 §1).
  readonly quantity: string;
  readonly unitPrice: string;
  readonly vatTreatmentId: string;
  // The rate of the treatment of the line in basis points; null for a supply without a rate on the document.
  readonly rateBp: number | null;
}

export interface LineSums {
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
}

export interface TreatmentSums {
  readonly vatTreatmentId: string;
  readonly rateBp: number | null;
  readonly netCents: number;
  readonly vatCents: number;
}

export interface InvoiceTotals extends LineSums {
  readonly lines: readonly LineSums[];
  // One row per VAT treatment, in the order the treatments first appear on the lines.
  readonly byTreatment: readonly TreatmentSums[];
}

// The sums of an outgoing document (ADR-003 §7 "Тоталите": the totals are the sum of the lines). The value and the VAT
// are rounded on each line, so the totals and the rows by treatment are sums of whole cents and always agree.
export function invoiceTotals(lines: readonly InvoiceLineInput[]): InvoiceTotals {
  const sums = lines.map((line) => {
    const netCents = lineNetCents(line.quantity, line.unitPrice);
    const vatCents = vatCentsOf(netCents, line.rateBp);
    return { netCents, vatCents, grossCents: sumCents([netCents, vatCents]) };
  });
  const byTreatment = new Map<string, TreatmentSums>();
  lines.forEach((line, index) => {
    const sum = sums[index];
    if (sum === undefined) return;
    const known = byTreatment.get(line.vatTreatmentId);
    byTreatment.set(line.vatTreatmentId, {
      vatTreatmentId: line.vatTreatmentId,
      rateBp: line.rateBp,
      netCents: sumCents([known?.netCents ?? 0, sum.netCents]),
      vatCents: sumCents([known?.vatCents ?? 0, sum.vatCents]),
    });
  });
  const netCents = sumCents(sums.map((s) => s.netCents));
  const vatCents = sumCents(sums.map((s) => s.vatCents));
  return { lines: sums, netCents, vatCents, grossCents: sumCents([netCents, vatCents]), byTreatment: [...byTreatment.values()] };
}

// The term for issuing an invoice, in days from the tax event (INV-219 К10: „срокът е 5 дни (чл. 113, ал. 4 ЗДДС)“).
export const INVOICE_TERM_DAYS = 5;

// How many days after the tax event the invoice is issued, when that is more than the 5 days of the law; null for an
// invoice in time.
export function lateInvoiceDays(issueDate: LocalDate, taxEventDate: LocalDate): number | null {
  const days = daysBetween(taxEventDate, issueDate);
  return days > INVOICE_TERM_DAYS ? days : null;
}

// The VAT month of an issued invoice (the rule of the task of the issuing, INV-167): the month of its issue; an
// invoice issued late goes to the month of its tax event.
export function invoiceVatPeriod(issueDate: LocalDate, taxEventDate: LocalDate): YearMonth {
  const date = lateInvoiceDays(issueDate, taxEventDate) === null ? issueDate : taxEventDate;
  return date.slice(0, 7);
}

// The accounting month of an issued invoice: the month of its tax event, when the income is earned.
export function invoiceAccountingPeriod(taxEventDate: LocalDate): YearMonth {
  return taxEventDate.slice(0, 7);
}

// The data of the recipient an invoice carries (ЗДДС чл. 114, ал. 1, т. 7: "име и адрес на получателя по
// доставката"), in the order a message names them.
const RECIPIENT_FIELDS = ['name', 'street', 'city'] as const;
export type RecipientInvoiceField = (typeof RECIPIENT_FIELDS)[number];
export type RecipientInvoiceData = Readonly<Record<RecipientInvoiceField, string | null>>;

// The fields of the recipient that are missing or blank.
export function missingRecipientInvoiceData(recipient: RecipientInvoiceData): RecipientInvoiceField[] {
  return RECIPIENT_FIELDS.filter((field) => (recipient[field] ?? '').trim() === '');
}
