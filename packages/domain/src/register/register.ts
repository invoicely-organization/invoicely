import type { DocumentKind, IssuedDocumentStatus, SalesDocumentKindFilter, SalesDocumentState, SalesDocumentStateFilter } from '@invoicely/shared';
import { sumCents } from '../money/index.ts';
import { numberOf } from '../numbering/index.ts';

// The register of the sales documents of a company: what each row says, the months and the gaps of the numbering in
// their place. Pure: the service reads the documents and the sums and shows the answer.

// A calendar date as text, 'YYYY-MM-DD', and a month as text, 'YYYY-MM'.
type LocalDate = string;
type YearMonth = string;

/** What the state of a row is read from. */
export interface RowStateInput {
  readonly kind: DocumentKind;
  readonly status: IssuedDocumentStatus;
  readonly dueDate: LocalDate | null;
  /** The day the document was marked paid; null for an unpaid one. */
  readonly paidOn: LocalDate | null;
}

/**
 * The state of a row on the day `today` (in Sofia): „Чернова“, „Анулирана“, and for an issued document „Платена“,
 * „Неплатена“ or „Просрочена“: unpaid with a due date in the past. A proforma asks for a payment and is never overdue.
 */
export function rowStateOf(document: RowStateInput, today: LocalDate): SalesDocumentState {
  if (document.status === 'draft') return 'draft';
  if (document.status === 'void') return 'voided';
  if (document.paidOn !== null) return 'paid';
  const overdue = document.kind !== 'proforma' && document.dueDate !== null && document.dueDate < today;
  return overdue ? 'overdue' : 'unpaid';
}

/** The sum in euro of the documents of one kind and status, of a month. */
export interface IssuedSum {
  readonly kind: DocumentKind;
  readonly status: IssuedDocumentStatus;
  readonly grossEurCents: number;
}

/**
 * The sum of what was issued, in euro: the issued invoices and debit notes less the credit notes. The proformas, the
 * drafts and the void documents are not in it.
 */
export function issuedEurCents(sums: readonly IssuedSum[]): number {
  return sumCents(
    sums.map((sum) => {
      if (sum.status !== 'issued' || sum.kind === 'proforma') return 0;
      return sum.kind === 'credit_note' ? -sum.grossEurCents : sum.grossEurCents;
    }),
  );
}

/** What the debt of a counterparty reads of one of its documents. */
export interface OwedDocument {
  readonly kind: DocumentKind;
  readonly status: IssuedDocumentStatus;
  /** The day the document was marked paid; null for an unpaid one. */
  readonly paidOn: LocalDate | null;
  /** The sum of the document in euro, never negative. */
  readonly grossEurCents: number;
}

/**
 * „Дължи“: what a counterparty owes on its documents, in euro: the issued unpaid invoices and debit notes less the
 * issued unpaid credit notes. The proformas, the drafts, the void and the paid documents are not in it. Below zero
 * the company owes the counterparty.
 */
export function owedEurCents(documents: readonly OwedDocument[]): number {
  return issuedEurCents(documents.filter((document) => document.paidOn === null));
}

/** A document of the register, read from the newest date down and in a day from the largest number down. */
export interface RegisterDocument extends RowStateInput {
  readonly number: string;
  readonly issueDate: LocalDate;
  /** The sum of the document in its currency, never negative. */
  readonly grossCents: number;
  /** The next number above it that a document of its sequence carries; null for the largest one. */
  readonly numberAbove: string | null;
}

export type RegisterRow<Document extends RegisterDocument> =
  | {
      readonly type: 'document';
      readonly month: YearMonth;
      readonly state: SalesDocumentState;
      /** The sum as the row shows it: of a credit note with a minus. */
      readonly grossCents: number;
      readonly document: Document;
    }
  /** Numbers no document carries, `from` to `to`; one number when they are the same. */
  | { readonly type: 'gap'; readonly month: YearMonth; readonly from: string; readonly to: string };

/** Up to this many missing numbers in a row are a row each; a longer run is one row. */
export const GAP_ROWS_MAX = 20;

// The rows of the numbers missing between a document and the next number above it, the largest first.
function gapRowsAbove(document: RegisterDocument, month: YearMonth): RegisterRow<never>[] {
  if (document.kind === 'proforma' || document.numberAbove === null) return [];
  const from = Number(document.number) + 1;
  const to = Number(document.numberAbove) - 1;
  if (to < from) return [];
  if (to - from + 1 > GAP_ROWS_MAX) return [{ type: 'gap', month, from: numberOf(from), to: numberOf(to) }];
  const rows: RegisterRow<never>[] = [];
  for (let number = to; number >= from; number -= 1) rows.push({ type: 'gap', month, from: numberOf(number), to: numberOf(number) });
  return rows;
}

/**
 * The rows of the register, in the order of `documents`: each document with the month of its date of issue, its state
 * on `today` and its sum, and with `gaps` the numbers of the sequence of the invoices that no document carries, each
 * where its number would be: right above the document with the next number under it, in its month. The proformas have
 * no gaps (ADR-0001).
 */
export function registerRows<Document extends RegisterDocument>(
  documents: readonly Document[],
  options: { readonly today: LocalDate; readonly gaps: boolean },
): RegisterRow<Document>[] {
  return documents.flatMap((document): RegisterRow<Document>[] => {
    const month = document.issueDate.slice(0, 7);
    return [
      ...(options.gaps ? gapRowsAbove(document, month) : []),
      {
        type: 'document',
        month,
        state: rowStateOf(document, options.today),
        grossCents: document.kind === 'credit_note' ? -document.grossCents : document.grossCents,
        document,
      },
    ];
  });
}

/**
 * Whether the register shows the rows of the gaps: only in the whole sequence of the invoices, so not while searching,
 * with a filter by state, or among the notes or the proformas alone.
 */
export function showsGaps(filter: {
  readonly q: string;
  readonly kind: SalesDocumentKindFilter | null;
  readonly state: SalesDocumentStateFilter | null;
}): boolean {
  return filter.q === '' && filter.state === null && (filter.kind === null || filter.kind === 'invoice');
}

export type PaymentChange =
  | { readonly ok: true; readonly paidOn: LocalDate | null }
  | { readonly ok: false; readonly code: 'NOT_ISSUED' | 'DOCUMENT_VOID'; readonly message: string };

/**
 * „Платена“ and „Неплатена“: only an issued document. Paid is the day `today`, the day the person marks it; a
 * document already paid keeps the day it was paid. Unpaid takes the day away.
 */
export function paymentOf(document: { readonly status: IssuedDocumentStatus; readonly paidOn: LocalDate | null }, paid: boolean, today: LocalDate): PaymentChange {
  if (document.status === 'draft') return { ok: false, code: 'NOT_ISSUED', message: 'Документът не е издаден' };
  if (document.status === 'void') return { ok: false, code: 'DOCUMENT_VOID', message: 'Документът е анулиран' };
  return { ok: true, paidOn: paid ? (document.paidOn ?? today) : null };
}
