import type { ExpenseKind, ExpenseStatus } from '@invoicely/shared';
import { sumCents } from '../money/index.ts';

// The table „Потвърдени“ of the expenses of a company (the confirmed and the rejected ones): what each row says, its month, and the sum of a month. Pure: the
// service reads the expenses and the sums and shows the answer.

// A credit note takes away, however its supplier prints its sum: with a minus or without one.
function signed(kind: ExpenseKind | null, cents: number): number {
  return kind === 'credit_note' ? -Math.abs(cents) : cents;
}

/** An expense of the table: a confirmed one, or a rejected one, read from the newest date down. */
export interface ExpenseTableDocument {
  /** Null: a rejected expense whose kind nobody read or chose. */
  readonly kind: ExpenseKind | null;
  /** The date the row stands by: the date of issue, and of a rejected expense without one, the day it was received. */
  readonly tableDate: string;
  /** The total printed in the document, in cents of its currency; null: a rejected expense no sum was read of. */
  readonly grossCents: number | null;
  /** The same total in euro, by the rate the expense was confirmed with; null: no sum, or not confirmed in euro. */
  readonly grossEurCents: number | null;
}

export interface ExpenseTableRow<Document extends ExpenseTableDocument> {
  /** The month of the date of the row, 'YYYY-MM'. */
  readonly month: string;
  /** The sum as the row shows it: of a credit note with a minus. */
  readonly grossCents: number | null;
  /** The same in euro, with the same sign: what the sum of the month counts. */
  readonly grossEurCents: number | null;
  readonly document: Document;
}

/** The rows of the table, in the order of `documents`: each with the month of its date and its sum. */
export function expenseTableRows<Document extends ExpenseTableDocument>(documents: readonly Document[]): ExpenseTableRow<Document>[] {
  return documents.map((document) => ({
    month: document.tableDate.slice(0, 7),
    grossCents: document.grossCents === null ? null : signed(document.kind, document.grossCents),
    grossEurCents: document.grossEurCents === null ? null : signed(document.kind, document.grossEurCents),
    document,
  }));
}

/** The sum in euro of the expenses of one kind and status of a month, all printed with the same sign. */
export interface ExpenseSum {
  readonly kind: ExpenseKind;
  readonly status: ExpenseStatus;
  readonly grossEurCents: number;
}

/**
 * The sum of what was confirmed, in euro: the confirmed invoices and debit notes less the credit notes. What is
 * rejected, and what still waits, is not in it.
 */
export function confirmedEurCents(sums: readonly ExpenseSum[]): number {
  return sumCents(sums.map((sum) => (sum.status === 'confirmed' ? signed(sum.kind, sum.grossEurCents) : 0)));
}
