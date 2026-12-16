import { type DocumentKind, type IssuedDocumentStatus, type SequenceKind, bgDate } from '@invoicely/shared';

// The numbers of the documents a company issues (ADR-0001): 10 digits, one sequence for the invoices and the notes and
// one for the proformas. A draft has its number from the start; the numbers of a sequence are the numbers of the
// documents that exist in it, drafts included, so a deleted draft holds nothing. Pure: the service reads the numbers
// and applies the answer.

const DIGITS = 10;

/** The number of the first document of an empty sequence. */
export const FIRST_NUMBER = '0000000001';

/** A number as a sequence keeps it: ten digits. */
export function numberOf(value: number): string {
  return String(value).padStart(DIGITS, '0');
}

/** The kinds of documents of each sequence: the invoices with their notes, the only one with gaps, and the proformas. */
export const SEQUENCE_DOCUMENT_KINDS: Readonly<Record<SequenceKind, readonly DocumentKind[]>> = {
  invoice: ['invoice', 'debit_note', 'credit_note'],
  proforma: ['proforma'],
};

/** The sequence a document of this kind takes its number from. */
export function sequenceOf(kind: DocumentKind): SequenceKind {
  return kind === 'proforma' ? 'proforma' : 'invoice';
}

/** The number of a new draft: the largest number of the sequence plus one, never a gap; the first one when it is empty. */
export function nextNumber(taken: readonly string[]): string {
  if (taken.length === 0) return FIRST_NUMBER;
  return numberOf(Math.max(...taken.map(Number)) + 1);
}

/** Numbers in a row that no document carries: `from` to `to`, both of them. */
export interface NumberGap {
  readonly from: string;
  readonly to: string;
}

/**
 * The gaps of a sequence: the numbers between its smallest and its largest number that no document carries, so a
 * company that started at 0000004311 has none under it. The proformas have no gaps: the caller asks only for the
 * sequence of the invoices.
 */
export function gapsOf(taken: readonly string[]): NumberGap[] {
  const sorted = [...new Set(taken.map(Number))].sort((a, b) => a - b);
  const gaps: NumberGap[] = [];
  sorted.forEach((value, index) => {
    const before = sorted[index - 1];
    if (before !== undefined && value - before > 1) gaps.push({ from: numberOf(before + 1), to: numberOf(value - 1) });
  });
  return gaps;
}

/**
 * Whether the draft with `number` is the first document of an empty sequence, still at the first number: the hint
 * „Ако си издавал в друга програма, смени го на следващия номер“ is shown next to it. `others` are the numbers of the
 * other documents of the sequence.
 */
export function startsSequence(number: string, others: readonly string[]): boolean {
  return number === FIRST_NUMBER && others.length === 0;
}

/**
 * A number of a sequence with the date of issue of its document (null when it has none) and whether the document was
 * issued. Only the date of an issued document is a fact the order of the dates is kept by: a draft may still change
 * its date, and a void number that fills a gap was never issued and carries the day it was made void.
 */
export interface SequenceNumber {
  readonly number: string;
  readonly issueDate: string | null;
  readonly issued: boolean;
}

export interface NumberRefusal<Code extends string> {
  readonly code: Code;
  readonly message: string;
}

export interface NumberWarning {
  readonly code: 'NUMBER_FILLS_GAP';
  readonly message: string;
}

export type NumberChange =
  | { readonly ok: true; readonly warning: NumberWarning | null }
  | ({ readonly ok: false } & NumberRefusal<'NUMBER_INVALID' | 'NUMBER_TAKEN' | 'NUMBER_DATE_OUT_OF_ORDER'>);

// Ten digits, not all of them zero.
const NUMBER = /^(?=\d*[1-9])\d{10}$/;

// Why a document with `number` may not carry the date `issueDate`: the numbers of a sequence follow the dates, so the
// date is not before the one of the nearest issued number under it and not after the one of the nearest issued number
// above it. Null when it may. A neighbour without a date is not compared with.
function dateOutOfOrder(number: string, issueDate: string, others: readonly SequenceNumber[]): string | null {
  const value = Number(number);
  let under: SequenceNumber | null = null;
  let above: SequenceNumber | null = null;
  for (const other of others) {
    if (!other.issued) continue;
    const n = Number(other.number);
    if (n < value && (under === null || n > Number(under.number))) under = other;
    if (n > value && (above === null || n < Number(above.number))) above = other;
  }
  if (under !== null && under.issueDate !== null && issueDate < under.issueDate) {
    return `Номер ${under.number} е от ${bgDate(under.issueDate)}. Датата на издаване не може да е преди нея.`;
  }
  if (above !== null && above.issueDate !== null && issueDate > above.issueDate) {
    return `Номер ${above.number} е от ${bgDate(above.issueDate)}. Датата на издаване не може да е след нея.`;
  }
  return null;
}

/**
 * Whether a draft with the date `issueDate` may take `number` (ADR-0001); `others` are the other documents of its
 * sequence, the drafts too. Forward, above every number of the sequence, it is free whatever its date: what „Издай“
 * asks of the date is said then. Back, under the largest number, only with a date between the dates of the issued
 * numbers next to it, the same neighbours „Издай“ looks at, so a change is never stricter than issuing; in the
 * sequence of the invoices a number between its smallest and its largest one is a gap and is taken with a warning,
 * never refused for being one. A number of another document and a text that is not ten digits are refused.
 */
export function changeNumber(change: {
  readonly sequence: SequenceKind;
  readonly number: string;
  readonly issueDate: string;
  readonly others: readonly SequenceNumber[];
}): NumberChange {
  const { number, others } = change;
  if (!NUMBER.test(number)) return { ok: false, code: 'NUMBER_INVALID', message: 'Номерът е десет цифри' };
  if (others.some((other) => other.number === number)) {
    return { ok: false, code: 'NUMBER_TAKEN', message: `Номер ${number} вече е на друг документ` };
  }
  const taken = others.map((other) => Number(other.number));
  const back = taken.length > 0 && Number(number) < Math.max(...taken);
  const wrongDate = back ? dateOutOfOrder(number, change.issueDate, others) : null;
  if (wrongDate !== null) return { ok: false, code: 'NUMBER_DATE_OUT_OF_ORDER', message: wrongDate };
  const isGap = change.sequence === 'invoice' && back && Number(number) > Math.min(...taken);
  return {
    ok: true,
    warning: isGap ? { code: 'NUMBER_FILLS_GAP', message: `Номер ${number} е пропуснат. Документът ще го запълни.` } : null,
  };
}

/**
 * Why a draft may not be issued with its number and date, or null when it may: its date is between the dates of the
 * issued numbers next to it. `others` are the other documents of its sequence; the ones never issued (a draft, a void
 * number that fills a gap) are not in the order of the dates.
 */
export function issueDateRefusal(document: {
  readonly number: string;
  readonly issueDate: string;
  readonly others: readonly SequenceNumber[];
}): NumberRefusal<'INVOICE_DATE_OUT_OF_ORDER'> | null {
  const message = dateOutOfOrder(document.number, document.issueDate, document.others);
  return message === null ? null : { code: 'INVOICE_DATE_OUT_OF_ORDER', message };
}

/**
 * Whether a document is the void invoice „Анулирай номера“ made to fill a gap: void without ever being issued. It
 * has the number only: its sheet and its PDF say that it is void and why, and it has no UBL file, no protocol, no
 * document in its place, and no place in the order of the dates.
 */
export function fillsGap(document: { readonly status: IssuedDocumentStatus; readonly issuedAt: Date | null }): boolean {
  return document.status === 'void' && document.issuedAt === null;
}

/** The reason a void invoice that fills a gap carries. */
export const VOIDED_NUMBER_REASON = 'Анулиран номер, запълва пропуск';

/** The void invoice that fills a gap: it has the number and nothing else, no counterparty and no lines. */
export interface VoidedNumberDocument {
  readonly kind: 'invoice';
  readonly status: 'void';
  readonly number: string;
  readonly issueDate: string;
  readonly voidReason: string;
}

export type NumberVoiding =
  | { readonly ok: true; readonly document: VoidedNumberDocument }
  | ({ readonly ok: false } & NumberRefusal<'NUMBER_NOT_A_GAP'>);

/**
 * „Анулирай номера“ (ADR-0001): only a number that is a gap of the sequence of the invoices, so one between its
 * smallest and its largest number that no document carries. It gives the void invoice that fills it, of the day
 * `today`. `taken` are the numbers of the documents of the sequence, the drafts too; the smallest, the largest and the
 * document with this very number are enough.
 */
export function voidNumber(voiding: { readonly number: string; readonly taken: readonly string[]; readonly today: string }): NumberVoiding {
  const { number, taken } = voiding;
  const values = taken.map(Number);
  const isGap = NUMBER.test(number) && !taken.includes(number) && values.length > 0 && Number(number) > Math.min(...values) && Number(number) < Math.max(...values);
  if (!isGap) return { ok: false, code: 'NUMBER_NOT_A_GAP', message: 'Този номер не е пропуск в поредицата' };
  return { ok: true, document: { kind: 'invoice', status: 'void', number, issueDate: voiding.today, voidReason: VOIDED_NUMBER_REASON } };
}
