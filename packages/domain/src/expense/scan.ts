import { EXPENSE_TEXT_MAX, type ExpenseKind, isLocalDate } from '@invoicely/shared';
import { formatCents } from '../money/index.ts';
import type { ExpenseFields, ExpenseLine, ExpenseParty, ExpenseSnapshot, ExpenseTextField, FieldSource, ScanNote } from './expense.ts';

// What a scan read of a document, and what an expense takes of it (the spec „Сканирането“). The scan reads; it decides
// nothing. A value the form cannot hold (a date that is no date, a country that is no code, a text longer than its
// field) is not taken: the field stays empty with a note, never a guess. Every note of the scan to a field of the form
// stands under that field; what the scan read is kept next to the value of the field, with its place on the page.

// Where a field is on its page: a rectangle in pixels of the image of the page.
export interface ScannedBox {
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

// A field as the scan read it: the value (null: it is not in the document, or cannot be read), its place when the scan
// knows it, a note when it is empty or doubtful, and the values the scan hesitates between.
export interface Scanned<Value> {
  readonly value: Value | null;
  readonly box: ScannedBox | null;
  readonly note: string | null;
  readonly options?: readonly string[] | undefined;
}

// One document the scan found in the file, with the pages that are its own. The sums are in cents of its currency; a
// line by rate names its treatment by the code of the reference table.
export interface ScannedDocument {
  readonly pages: readonly number[];
  readonly kind: Scanned<ExpenseKind>;
  readonly number: Scanned<string>;
  readonly issueDate: Scanned<string>;
  readonly taxEventDate: Scanned<string>;
  readonly dueDate: Scanned<string>;
  readonly supplier: {
    readonly name: Scanned<string>;
    readonly eik: Scanned<string>;
    readonly vatNumber: Scanned<string>;
    readonly country: Scanned<string>;
    readonly address: Scanned<string>;
    readonly iban: Scanned<string>;
  };
  readonly recipient: { readonly name: Scanned<string>; readonly eik: Scanned<string>; readonly vatNumber: Scanned<string> };
  readonly currency: Scanned<string>;
  readonly rateLines: readonly { readonly treatment: Scanned<string>; readonly netCents: Scanned<number>; readonly vatCents: Scanned<number> }[];
  readonly grossCents: Scanned<number>;
  readonly correctedInvoice: { readonly number: Scanned<string>; readonly issueDate: Scanned<string> };
  readonly description: Scanned<string>;
  // A note for the whole document.
  readonly note: string | null;
  // What the document is, when it is not an invoice or a note („касова бележка“, „проформа“); null: it is one.
  readonly notInvoice: string | null;
}

// What one expense takes of a scan.
export interface ScannedExpense {
  // The pages of the file that are its own.
  readonly pages: readonly number[];
  readonly fields: ExpenseFields;
  readonly scanNotes: readonly ScanNote[];
  readonly fieldSources: Readonly<Record<string, FieldSource>>;
  // The recipient printed in the document; null when nothing of it was read.
  readonly recipient: ExpenseParty | null;
  // The address of the supplier as printed: the form has no field for it, the counterparty made at the confirmation does.
  readonly supplierAddress: string | null;
}

export interface ScanResultInput {
  readonly documents: readonly ScannedDocument[];
  // How many pages the scan was given.
  readonly scannedPages: number;
  // The pages the expense had before this scan; null: it has none yet (its first scan).
  readonly ownPages: readonly number[] | null;
  // The pages of the other expenses of the same file: a document on them is theirs, and is left to them.
  readonly takenPages: readonly number[];
}

const blank = (value: string | null): string | null => (value === null || value.trim() === '' ? null : value.trim());
const compact = (value: string | null): string | null => (blank(value) === null ? null : (value ?? '').replace(/\s/g, '').toUpperCase());

function notInvoiceNote(what: string): ScanNote {
  const name = blank(what);
  return {
    field: null,
    severity: 'error',
    text: `${name === null ? 'Документът не е' : `Документът е ${name}, а не`} фактура или известие. Разходът може само да се отхвърли.`,
    rejectOnly: true,
  };
}

const TOO_LONG_NOTE = 'Прочетеното не се побира в полето. Попълни го по снимката.';
const NOT_A_DATE_NOTE = 'Датата не се чете като дата. Попълни я по снимката.';
const NOT_A_COUNTRY_NOTE = 'Държавата не е разпозната. Избери я по снимката.';
const NO_CURRENCY_NOTE = 'Валутата не е прочетена от документа и е приета за евро. Провери я по снимката.';
const NO_KIND_NOTE = 'Видът на документа не е прочетен и е приет за фактура. Провери го по снимката.';
const SAME_RATE_NOTE = 'В документа има два реда с тази ставка: събрани са в един. Провери сумите по снимката.';

// One expense of one document of the scan.
function expenseOf(snapshot: ExpenseSnapshot, document: ScannedDocument, scannedPages: number): ScannedExpense {
  const scanNotes: ScanNote[] = [];
  const fieldSources: Record<string, FieldSource> = {};

  // A field of the form takes what the scan read of it: `kept` is the value the form holds (null when the read one
  // does not fit the form, with `refusal` as its note), `read` what is kept as read.
  const take = (field: string, scanned: Scanned<unknown>, kept: unknown, read: string | null, refusal: string | null = null): void => {
    if (read !== null || scanned.box !== null || scanned.note !== null) fieldSources[field] = { scanned: read, box: scanned.box };
    const text = blank(scanned.note) ?? (kept === null && read !== null ? refusal : null);
    if (text === null) return;
    const options = [...new Set((scanned.options ?? []).map((option) => option.trim()).filter((option) => option !== ''))];
    scanNotes.push({ field, severity: 'warning', text, ...(options.length >= 2 ? { options } : {}) });
  };

  const text = (field: ExpenseTextField, scanned: Scanned<string>, tidy: (value: string | null) => string | null = blank): string | null => {
    const read = tidy(scanned.value);
    const max = field in EXPENSE_TEXT_MAX ? EXPENSE_TEXT_MAX[field as keyof typeof EXPENSE_TEXT_MAX] : null;
    const kept = read !== null && max !== null && read.length > max ? null : read;
    take(field, scanned, kept, read, TOO_LONG_NOTE);
    return kept;
  };
  const date = (field: ExpenseTextField, scanned: Scanned<string>): string | null => {
    const read = blank(scanned.value);
    const kept = read !== null && isLocalDate(read) ? read : null;
    take(field, scanned, kept, read, NOT_A_DATE_NOTE);
    return kept;
  };
  const cents = (field: string, scanned: Scanned<number>): number | null => {
    const kept = scanned.value !== null && Number.isSafeInteger(scanned.value) ? scanned.value : null;
    take(field, scanned, kept, kept === null ? null : formatCents(kept));
    return kept;
  };

  const { supplier } = document;
  const countryRead = compact(supplier.country.value);
  const supplierCountry = countryRead !== null && /^[A-Z]{2}$/.test(countryRead) ? countryRead : null;
  take('supplierCountry', supplier.country, supplierCountry, countryRead, NOT_A_COUNTRY_NOTE);

  // The lines by rate: one for each treatment. A line whose rate the scan did not name is not guessed: it is said.
  const lines: ExpenseLine[] = [];
  const general: ScanNote[] = [];
  for (const line of document.rateLines) {
    const code = blank(line.treatment.value);
    const treatment = snapshot.treatments.find((one) => one.code === code);
    if (treatment === undefined) {
      const sums = [line.netCents.value === null ? null : `основа ${formatCents(line.netCents.value)}`, line.vatCents.value === null ? null : `ДДС ${formatCents(line.vatCents.value)}`].filter((part) => part !== null);
      general.push({ field: null, severity: 'warning', text: `AI прочете ред по ставка${sums.length === 0 ? '' : ` с ${sums.join(' и ')}`}, но не разпозна ставката му. Добави реда по снимката.` });
      continue;
    }
    const place = lines.findIndex((one) => one.treatmentId === treatment.id);
    if (place >= 0) {
      const before = lines[place];
      const sum = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a + b);
      if (before !== undefined) lines[place] = { treatmentId: treatment.id, netCents: sum(before.netCents, line.netCents.value), vatCents: sum(before.vatCents, line.vatCents.value) };
      scanNotes.push({ field: `line-${place}-net`, severity: 'warning', text: SAME_RATE_NOTE });
      continue;
    }
    const at = lines.length;
    take(`line-${at}-treatment`, line.treatment, treatment.id, treatment.title);
    lines.push({ treatmentId: treatment.id, netCents: cents(`line-${at}-net`, line.netCents), vatCents: cents(`line-${at}-vat`, line.vatCents) });
  }

  const kind = document.kind.value;
  take('kind', document.kind, kind, kind);
  const currencyRead = compact(document.currency.value);
  const currency = currencyRead !== null && /^[A-Z]{3}$/.test(currencyRead) ? currencyRead : null;
  take('currency', document.currency, currency, currencyRead);
  const isNote = kind === 'credit_note' || kind === 'debit_note';

  const fields: ExpenseFields = {
    kind: kind ?? 'invoice',
    supplierName: text('supplierName', supplier.name),
    supplierEik: text('supplierEik', supplier.eik, compact),
    supplierVatNumber: text('supplierVatNumber', supplier.vatNumber, compact),
    supplierCountry,
    supplierIban: text('supplierIban', supplier.iban, compact),
    number: text('number', document.number),
    issueDate: date('issueDate', document.issueDate),
    taxEventDate: date('taxEventDate', document.taxEventDate),
    // The day it was received is the day of the upload, not something the scan reads.
    receivedDate: snapshot.fields.receivedDate,
    dueDate: date('dueDate', document.dueDate),
    description: text('description', document.description),
    correctedNumber: isNote ? text('correctedNumber', document.correctedInvoice.number) : null,
    correctedIssueDate: isNote ? date('correctedIssueDate', document.correctedInvoice.issueDate) : null,
    currency: currency ?? 'EUR',
    lines,
    grossCents: cents('gross', document.grossCents),
  };

  // A kind or a currency the scan did not read is taken as the usual one, and that is said: only of a document
  // something was read of, and that is an invoice or a note.
  const somethingRead = fields.supplierName !== null || fields.number !== null || fields.grossCents !== null || lines.length > 0;
  const flagged = (field: string): boolean => scanNotes.some((note) => note.field === field);
  if (somethingRead && document.notInvoice === null) {
    if (kind === null && !flagged('kind')) scanNotes.push({ field: 'kind', severity: 'warning', text: NO_KIND_NOTE });
    if (currency === null && !flagged('currency')) scanNotes.push({ field: 'currency', severity: 'warning', text: NO_CURRENCY_NOTE });
  }

  if (document.notInvoice !== null) general.unshift(notInvoiceNote(document.notInvoice));
  const whole = blank(document.note);
  if (whole !== null) general.push({ field: null, severity: 'warning', text: whole });

  const recipient: ExpenseParty = { name: blank(document.recipient.name.value), eik: compact(document.recipient.eik.value), vatNumber: compact(document.recipient.vatNumber.value) };
  const pages = [...new Set(document.pages.filter((page) => page >= 1 && page <= scannedPages))].sort((a, b) => a - b);
  return {
    pages: pages.length === 0 ? Array.from({ length: scannedPages }, (_, at) => at + 1) : pages,
    fields,
    scanNotes: [...general, ...scanNotes],
    fieldSources,
    recipient: recipient.name === null && recipient.eik === null && recipient.vatNumber === null ? null : recipient,
    supplierAddress: blank(supplier.address.value),
  };
}

/**
 * The expenses of the result of a scan: the first is the expense that was scanned, the rest are new ones, one for each
 * other document of the file. The expense takes the document on the pages it had (the most of them); at its first scan,
 * the first document. A document on the pages of another expense of the file is that expense's, and is left to it.
 */
export function scannedExpenses(snapshot: ExpenseSnapshot, input: ScanResultInput): ScannedExpense[] {
  const { documents, ownPages, takenPages } = input;
  const free = documents.filter((document) => !document.pages.some((page) => takenPages.includes(page)));
  const shared = (document: ScannedDocument): number => (ownPages === null ? 0 : document.pages.filter((page) => ownPages.includes(page)).length);
  const most = Math.max(0, ...documents.map(shared));
  const own = (most === 0 ? undefined : documents.find((document) => shared(document) === most)) ?? free[0] ?? documents[0];
  if (own === undefined) return [];
  return [own, ...free.filter((document) => document !== own)].map((document) => expenseOf(snapshot, document, input.scannedPages));
}
