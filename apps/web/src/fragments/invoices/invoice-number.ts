import { refusedNumberMessage, sequenceNumberOf, skippedNumbers, startNumberSchema } from '@invoicely/shared';
import type { NumberSequence } from '../../services/sequences';

/** The sequence of the invoices as „Фактура №“ needs it (INV-226 К12–К16; ADR-009 §4). */
export interface InvoiceNumbering {
  /** The sequence has its start: the first invoice or „Номерация“ set it. */
  readonly started: boolean;
  readonly lastNumber: string | null;
  /** The next number of a started sequence; null before the start. */
  readonly nextNumber: string | null;
  /** What the server proposes for the first invoice (at least 0000000001); null once started. */
  readonly suggested: string | null;
}

/** What „Фактура №“ says under itself for what is written in it. */
export type NumberState =
  /** Empty before the first invoice (К12): the suggestion is the placeholder. */
  | { readonly kind: 'first'; readonly suggested: string }
  /** Not a number of 1 to 10 digits above 0: the contract says it at „Издай“. */
  | { readonly kind: 'invalid' }
  /** Issued already or before the last (К15). */
  | { readonly kind: 'refused'; readonly message: string }
  /** A jump forward (К16): the numbers left out and the next one in order. */
  | { readonly kind: 'skip'; readonly number: string; readonly from: string; readonly to: string; readonly next: string }
  /** The number the invoice will take and the two after it (К13). */
  | { readonly kind: 'ok'; readonly number: string; readonly following: readonly [string, string] };

export function numberingOf(sequence: NumberSequence | undefined): InvoiceNumbering {
  return {
    started: sequence !== undefined && sequence.startNumberSetAt !== null,
    lastNumber: sequence?.lastNumber ?? null,
    nextNumber: sequence?.nextNumber ?? null,
    suggested: sequence?.suggestedStartNumber ?? null,
  };
}

/** „Фактура №“ of a new invoice (К12, К14): the next number once the sequence is started, else empty. */
export function initialNumber(numbering: InvoiceNumbering): string {
  return numbering.started ? (numbering.nextNumber ?? '') : '';
}

// The first number the sequence can give now: the next one, or before the start the suggestion.
function firstFree(numbering: InvoiceNumbering): string {
  return (numbering.started ? numbering.nextNumber : numbering.suggested) ?? sequenceNumberOf('1');
}

export function numberStateOf(numbering: InvoiceNumbering, typed: string): NumberState {
  // Emptied in a started sequence, the field is the next number.
  const text = typed.trim() === '' && numbering.started ? (numbering.nextNumber ?? '') : typed.trim();
  if (text === '') return { kind: 'first', suggested: firstFree(numbering) };
  if (!startNumberSchema.safeParse(text).success) return { kind: 'invalid' };
  const refusal = refusedNumberMessage(numbering.lastNumber, firstFree(numbering), text);
  if (refusal !== null) return { kind: 'refused', message: refusal };
  const number = sequenceNumberOf(text);
  // Before the start there is nothing to leave out: the first invoice sets where the numbers begin (К13).
  const skipped = numbering.started ? skippedNumbers(numbering.nextNumber, text) : null;
  if (skipped !== null && numbering.nextNumber !== null) return { kind: 'skip', number, ...skipped, next: numbering.nextNumber };
  return { kind: 'ok', number, following: [sequenceNumberOf(String(Number(text) + 1)), sequenceNumberOf(String(Number(text) + 2))] };
}

/** The number „Издай“ asks about (К12, К16, К17): the one written, else the next, else the suggestion. */
export function numberToIssue(numbering: InvoiceNumbering, typed: string): string {
  const text = typed.trim();
  return startNumberSchema.safeParse(text).success ? sequenceNumberOf(text) : firstFree(numbering);
}
