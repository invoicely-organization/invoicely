import type { ExpenseKind, ExpenseStatus } from '@invoicely/shared';
import { sumCents } from '../money/index.ts';

// The table „Потвърдени“ of the expenses of a company: what each row says, its month, and the sum of a month. Pure: the
// service reads the expenses and the sums and shows the answer.

// A credit note takes away, however its supplier prints its sum: with a minus or without one.
function signed(kind: ExpenseKind, cents: number): number {
  return kind === 'credit_note' ? -Math.abs(cents) : cents;
}

/** A confirmed expense of the table, read from the newest date of issue down. */
export interface ExpenseTableDocument {
  readonly kind: ExpenseKind;
  readonly issueDate: string;
  /** The total printed in the document, in cents of its currency. */
  readonly grossCents: number;
}

export interface ExpenseTableRow<Document extends ExpenseTableDocument> {
  /** The month of the date of issue, 'YYYY-MM'. */
  readonly month: string;
  /** The sum as the row shows it: of a credit note with a minus. */
  readonly grossCents: number;
  readonly document: Document;
}

/** The rows of the table, in the order of `documents`: each with the month of its date of issue and its sum. */
export function expenseTableRows<Document extends ExpenseTableDocument>(documents: readonly Document[]): ExpenseTableRow<Document>[] {
  return documents.map((document) => ({ month: document.issueDate.slice(0, 7), grossCents: signed(document.kind, document.grossCents), document }));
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
