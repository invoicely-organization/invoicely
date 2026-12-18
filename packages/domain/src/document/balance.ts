import { type Currency, bgDate } from '@invoicely/shared';
import { decimalCents, formatCents } from '../money/index.ts';
import { invoiceTotals } from '../vat/index.ts';

// What is left of an invoice for its credit notes, and of a proforma for the invoices made by it.
//
// A credit note lowers the tax base of the supply of its invoice (ЗДДС чл. 115, ал. 1), and a debit note raises it
// (чл. 115, ал. 2): the base of a supply cannot go below zero, so the credit notes to one invoice take away at most its
// base plus the bases of its debit notes. The base is of each VAT treatment by itself (ADR-0006: the VAT is of the
// base of each rate), so a note cannot lower the base of 20 % below zero while 9 % has some left. Only issued notes
// count: a draft is not a document yet, and a void one never was (чл. 116). The notes are in the currency of their
// invoice, so the bases are compared in it.
//
// A proforma is not a tax document; an invoice by it may be for an advance and another one for the rest (чл. 25,
// ал. 7). What is invoiced of it is what its issued invoices in its currency carry, by treatment as well.

/** The base of one VAT treatment of a document, in its currency. */
export interface TreatmentNet {
  readonly vatTreatmentId: string;
  readonly netCents: number;
}

/** The sums of a document tied to the one of a snapshot, as the rule of the balance reads them. */
export interface LinkedSums {
  readonly currency: Currency;
  readonly grossCents: number;
  readonly byTreatment: readonly TreatmentNet[];
}

/** What the balance reads of a tied document: its kind, its status, its number and its sums. */
export interface BalanceDocument {
  readonly kind: string;
  readonly status: string;
  readonly number: string;
  readonly sums?: LinkedSums | undefined;
}

/** The base of each treatment of the lines, in the order the treatments first appear. */
export function netsOf(lines: readonly { readonly vatTreatmentId: string; readonly quantity: string; readonly unitPrice: string | null }[]): TreatmentNet[] {
  const totals = invoiceTotals(lines.map((line) => ({ ...line, unitPrice: line.unitPrice ?? '0', rateBp: null })));
  return totals.byTreatment.map((row) => ({ vatTreatmentId: row.vatTreatmentId, netCents: row.netCents }));
}

const counted = (other: BalanceDocument): other is BalanceDocument & { readonly sums: LinkedSums } => other.status === 'issued' && other.sums !== undefined;

/**
 * The base of each treatment the credit notes to an invoice may still take: the base of the invoice, plus its issued
 * debit notes, less its issued credit notes. A treatment only a debit note has is there too.
 */
export function creditableByTreatment(invoice: readonly TreatmentNet[], notes: readonly BalanceDocument[]): Map<string, number> {
  const left = new Map<string, number>(invoice.map((row) => [row.vatTreatmentId, row.netCents]));
  for (const note of notes.filter(counted)) {
    const sign = note.kind === 'debit_note' ? 1 : note.kind === 'credit_note' ? -1 : 0;
    for (const row of note.sums.byTreatment) left.set(row.vatTreatmentId, (left.get(row.vatTreatmentId) ?? 0) + sign * row.netCents);
  }
  return left;
}

/** The base of each treatment of a proforma that its issued invoices in its currency do not carry yet. */
export function invoiceableByTreatment(proforma: readonly TreatmentNet[], currency: Currency, invoices: readonly BalanceDocument[]): Map<string, number> {
  const left = new Map<string, number>(proforma.map((row) => [row.vatTreatmentId, row.netCents]));
  for (const invoice of invoices.filter(counted).filter((one) => one.kind === 'invoice' && one.sums.currency === currency)) {
    for (const row of invoice.sums.byTreatment) if (left.has(row.vatTreatmentId)) left.set(row.vatTreatmentId, (left.get(row.vatTreatmentId) ?? 0) - row.netCents);
  }
  return left;
}

/** One line for each treatment with something left: the person sees what remains and changes it. */
export function remainderLines(left: ReadonlyMap<string, number>, description: string) {
  return [...left.entries()]
    .filter(([, netCents]) => netCents > 0)
    .map(([vatTreatmentId, netCents]) => ({
      productId: null,
      description,
      unitCode: 'H87' as const,
      quantity: '1',
      unitPrice: decimalCents(netCents),
      vatTreatmentId,
      saveAsProduct: false,
    }));
}

/** What the panel of an issued invoice or proforma shows: how much of it is done (credited, invoiced) and how much is left, with VAT. */
export interface Balance {
  readonly doneCents: number;
  readonly remainingCents: number;
}

/**
 * Of an issued invoice: what its issued credit notes took and what is left of it with its issued debit notes. Of an
 * issued proforma: what its issued invoices in its currency carry and what is left. Null for every other document.
 */
export function balanceOf(document: BalanceDocument & { readonly sums: LinkedSums }, related: readonly BalanceDocument[]): Balance | null {
  if (document.status !== 'issued') return null;
  const issued = related.filter(counted);
  const sum = (kind: string) => issued.filter((one) => one.kind === kind && one.sums.currency === document.sums.currency).reduce((total, one) => total + one.sums.grossCents, 0);
  if (document.kind === 'invoice') {
    const credited = sum('credit_note');
    return { doneCents: credited, remainingCents: document.sums.grossCents + sum('debit_note') - credited };
  }
  if (document.kind === 'proforma') {
    const invoiced = sum('invoice');
    return { doneCents: invoiced, remainingCents: document.sums.grossCents - invoiced };
  }
  return null;
}

const money = (cents: number, currency: Currency): string => `${formatCents(cents)} ${currency}`;

/**
 * What stops a credit note that takes more than is left of its invoice: for each treatment whose base it lowers by
 * more, a text that says by how much, what is left and which notes took the rest. Empty when it fits.
 */
export function overCreditTexts(args: {
  readonly note: readonly TreatmentNet[];
  readonly invoiceNumber: string;
  readonly invoice: readonly TreatmentNet[];
  readonly otherNotes: readonly BalanceDocument[];
  readonly currency: Currency;
  readonly titleOf: (vatTreatmentId: string) => string;
}): string[] {
  const left = creditableByTreatment(args.invoice, args.otherNotes);
  const many = new Set([...args.invoice, ...args.note].map((row) => row.vatTreatmentId)).size > 1;
  return args.note.flatMap((row) => {
    const available = Math.max(left.get(row.vatTreatmentId) ?? 0, 0);
    if (row.netCents <= available) return [];
    const taken = args.otherNotes
      .filter(counted)
      .filter((one) => one.kind === 'credit_note')
      .flatMap((one) => one.sums.byTreatment.filter((other) => other.vatTreatmentId === row.vatTreatmentId && other.netCents > 0).map((other) => `КИ № ${one.number} за ${money(other.netCents, args.currency)}`));
    const prefix = many ? `„${args.titleOf(row.vatTreatmentId)}“: к` : 'К';
    const after = taken.length === 0 ? '. Намали сумата.' : `: вече има ${taken.join(', ')}. Намали сумата или анулирай предишното известие.`;
    return [
      `${prefix}редитното известие намалява данъчната основа с ${money(row.netCents, args.currency)}, а по фактура № ${args.invoiceNumber} остават ${money(available, args.currency)}${after}`,
    ];
  });
}

/** Why the dates of a version of a treatment do not hold the date: it ended before it, or starts after it. */
export function outOfDateText(treatment: { readonly title: string; readonly validFrom: string; readonly validTo: string | null }, date: string, instead: string | null): string {
  const when = treatment.validTo !== null && treatment.validTo < date ? `важеше до ${bgDate(treatment.validTo)}` : `важи от ${bgDate(treatment.validFrom)}`;
  return `ДДС „${treatment.title}“ ${when}. За документ от ${bgDate(date)} избери ${instead === null ? 'друго' : `„${instead}“`}.`;
}
