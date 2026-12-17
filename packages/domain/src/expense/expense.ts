import { EURO, type ExpenseKind, type ExpenseStatus, HOME_COUNTRY, bgDate, isEuCountry, isValidEik, vatPrefixOf } from '@invoicely/shared';
import type { PublishedRate } from '../fx/index.ts';
import { eurCentsOf, formatCents, formatRateBp, sumCents, vatCentsOf } from '../money/index.ts';
import { type ScanResultInput, type ScannedExpense, scannedExpenses } from './scan.ts';

// The one rule of an expense (GLOSSARY „Разход“, „Бележка“). Every decision about an expense is made here, from a
// snapshot of what the decision looks at and the action asked for: the answer is a refusal (a code and a text in
// Bulgarian) or the changes to write. The service reads the snapshot, asks and writes the answer; it decides nothing.
//
// What is flagged on an expense comes from two places and is shown the same way: the notes of its scan, and what the
// code itself can check. Everything that can be worked out is worked out here, never asked of the scan. An error stops
// the confirmation until it is fixed; a warning asks only for a check.

export type ExpenseSeverity = 'error' | 'warning';

// The fields of an expense a note or a check points to, by the names of the contract. The sums of a line by rate are
// `line-<place from 0>-treatment`, `-net` and `-vat`; `lines` is the lines as a whole (an expense with none).
export const EXPENSE_TEXT_FIELDS = [
  'supplierName',
  'supplierEik',
  'supplierVatNumber',
  'supplierCountry',
  'supplierIban',
  'number',
  'issueDate',
  'taxEventDate',
  'receivedDate',
  'dueDate',
  'description',
  'correctedNumber',
  'correctedIssueDate',
] as const;
export type ExpenseTextField = (typeof EXPENSE_TEXT_FIELDS)[number];
export type ExpenseLinePart = 'treatment' | 'net' | 'vat';
export type ExpenseFieldId = ExpenseTextField | 'kind' | 'currency' | 'gross' | 'lines' | `line-${number}-${ExpenseLinePart}`;

export function lineField(place: number, part: ExpenseLinePart): ExpenseFieldId {
  return `line-${place}-${part}`;
}

// A note of the scan: to a field (why it is empty or doubtful) or, with no field, to the whole expense. `options` are
// the values the scan hesitates between.
export interface ScanNote {
  readonly field: string | null;
  readonly severity: ExpenseSeverity;
  readonly text: string;
  readonly options?: readonly string[];
  // Nothing in the form fixes it (a document that is not an invoice): the expense can only be rejected.
  readonly rejectOnly?: boolean;
}

// One flagged thing of an expense. `id` names it for „Вярно е“. `fields` are the fields it is fixed at (for the sum:
// every line by rate and the total). `rejectOnly`: nothing in the form fixes it, the expense can only be rejected.
// `expenseId`: the other expense it is about (a duplicate).
export interface ExpenseProblem {
  readonly id: string;
  readonly field: string | null;
  readonly severity: ExpenseSeverity;
  readonly text: string;
  readonly options?: readonly string[];
  readonly fields: readonly string[];
  readonly rejectOnly?: boolean;
  readonly expenseId?: string;
}

// A line by rate: one for each rate or ground printed in the document, with its base and its VAT in cents of the
// currency of the document, as printed (ADR-0003: never worked out from items). Null: not typed yet.
export interface ExpenseLine {
  readonly treatmentId: string;
  readonly netCents: number | null;
  readonly vatCents: number | null;
}

// What the form of an expense holds. The country is ISO 3166-1 alpha-2; the dates are 'YYYY-MM-DD'.
export interface ExpenseFields extends Readonly<Record<ExpenseTextField, string | null>> {
  readonly kind: ExpenseKind;
  readonly currency: string;
  readonly lines: readonly ExpenseLine[];
  // The total printed in the document, in cents of its currency.
  readonly grossCents: number | null;
}

// A VAT treatment an expense line may carry, in the version in force.
export interface ExpenseTreatment {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly rateBp: number | null;
  readonly requiresProtocol117: boolean;
}

// A side of the document as it is printed: the own company, or the recipient the scan read.
export interface ExpenseParty {
  readonly name: string | null;
  readonly eik: string | null;
  readonly vatNumber: string | null;
}

// What VIES said of the supplier, and for which ЕИК, VAT number and country it was asked: an answer for other ones is
// stale and says nothing. `skipped`: nothing to ask VIES with.
export interface SupplierCheck {
  readonly status: 'found' | 'not_found' | 'unavailable' | 'skipped';
  readonly eik: string | null;
  readonly vatNumber: string | null;
  readonly country: string | null;
  // The name VIES has, when it gives one.
  readonly name?: string | null;
}

// What the scan read of a field, kept next to its value: the value read, and whether a person changed it since.
export interface FieldSource {
  readonly scanned?: string | null;
  readonly box?: { readonly page: number; readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
  readonly changed?: boolean;
}

// What a decision about an expense looks at.
export interface ExpenseSnapshot {
  readonly status: ExpenseStatus;
  readonly fields: ExpenseFields;
  readonly scanNotes: readonly ScanNote[];
  readonly fieldSources: Readonly<Record<string, FieldSource>>;
  // The warnings a person marked „Вярно е“, by the id of the problem.
  readonly dismissed: readonly string[];
  // The treatments of an expense in force.
  readonly treatments: readonly ExpenseTreatment[];
  readonly company: ExpenseParty;
  // The recipient printed in the document, as the scan read it; null when nothing was read.
  readonly recipient: ExpenseParty | null;
  readonly supplierCheck: SupplierCheck | null;
  // The counterparty of the company with the ЕИК or the VAT number of the supplier.
  readonly counterparty: { readonly id: string; readonly name: string } | null;
  // The other expenses of the company with the same supplier and number, not rejected.
  readonly duplicates: readonly { readonly id: string }[];
  // The rate of the ECB of the currency of the expense for the date of its tax event, and without one for its date of
  // issue (rateDateOf); the rate a confirmed expense keeps. Null: the expense is in euro, or there is no rate.
  readonly rate: PublishedRate | null;
  // The day in Sofia.
  readonly today: string;
}

export type ExpenseAction =
  /** What is flagged: the errors first, then the warnings. */
  | { readonly type: 'problems' }
  /** The form as it is typed now; the snapshot holds the one before. */
  | { readonly type: 'change'; readonly fields: ExpenseFields }
  /** „Вярно е“ on a warning. */
  | { readonly type: 'dismiss'; readonly problemId: string }
  /** „Потвърди“: a person says the data is what the document prints. */
  | { readonly type: 'confirm' }
  /** „Сканирай наново“: the expense is scanned again, and the new scan takes the place of its values. */
  | { readonly type: 'rescan' }
  /** The result of the scan: what the scan read of the file, for the expense being scanned. `pageCount`: the pages of the file. */
  | ({ readonly type: 'scanResult'; readonly pageCount: number } & ScanResultInput)
  /** No scan read the file: it failed after its last attempt or the model refused (`failed`), or the scan is not on (`off`). */
  | { readonly type: 'notScanned'; readonly why: 'failed' | 'off' };

export type ExpenseRefusalCode = 'EXPENSE_NOT_AWAITING_CONFIRMATION' | 'EXPENSE_HAS_ERRORS' | 'VALIDATION_FAILED' | 'NOT_FOUND';
export interface ExpenseRefusal {
  readonly ok: false;
  readonly code: ExpenseRefusalCode;
  readonly message: string;
  // Of VALIDATION_FAILED: the wrong field of the change.
  readonly field?: string;
}

export interface ExpenseFlagged {
  readonly ok: true;
  readonly problems: readonly ExpenseProblem[];
}

// The changes a change of the form or „Вярно е“ writes.
export interface ExpenseChanged {
  readonly ok: true;
  readonly fields: ExpenseFields;
  readonly scanNotes: readonly ScanNote[];
  readonly fieldSources: Readonly<Record<string, FieldSource>>;
  readonly dismissed: readonly string[];
  // The base and the VAT of the document: the sums of its lines; null while a line has no base, or there is no line.
  readonly netCents: number | null;
  readonly vatCents: number | null;
  // The ЕИК, the VAT number or the country of the supplier changed: the check of the supplier runs again.
  readonly supplierChanged: boolean;
}

// The sums of an expense in euro (ADR-0006): the base and the VAT of each line by rate are turned into euro by
// themselves, by the rate of the ECB, and the sums of the document are their sums. An expense in euro has them as they
// are, with no rate.
export interface ExpenseEuro {
  readonly netEurCents: number;
  readonly vatEurCents: number;
  readonly grossEurCents: number;
  readonly lines: readonly { readonly treatmentId: string; readonly netEurCents: number; readonly vatEurCents: number }[];
  // The rate as the ECB published it (units of the currency for one euro) and the day it is of; null for the euro.
  readonly rate: string | null;
  readonly rateDate: string | null;
}

// The supplier as the form has it at the confirmation: the side of the document as printed, and what a new
// counterparty is made from.
export interface ConfirmedSupplier {
  readonly name: string | null;
  readonly eik: string | null;
  readonly vatNumber: string | null;
  readonly country: string | null;
  readonly iban: string | null;
}

// What „Потвърди“ writes: the expense is confirmed and remembers it was, with the snapshot of its two sides as the
// document prints them and its sums in euro. `counterpartyId`: the counterparty of the company the supplier is linked
// to; null: a new one is made from `supplier`.
export interface ExpenseConfirmed {
  readonly ok: true;
  readonly supplier: ConfirmedSupplier;
  readonly recipient: ExpenseParty;
  readonly euro: ExpenseEuro;
  readonly counterpartyId: string | null;
}

// What the result of a scan writes: the scanned expense first, with its sums, then a new expense for each other
// document of the file.
export interface ExpenseScanned {
  readonly ok: true;
  readonly expenses: readonly (ScannedExpense & { readonly netCents: number | null; readonly vatCents: number | null })[];
}

// „Сканирай наново“ is taken: the expense is being scanned.
export interface ExpenseRescanned {
  readonly ok: true;
  readonly status: 'scanning';
}

// A file no scan read: the expense awaits a confirmation as it was, with the note that says why.
export interface ExpenseNotScanned {
  readonly ok: true;
  readonly scanNotes: readonly ScanNote[];
}

export const EXPENSE_NOT_SCANNED_MESSAGE = 'Разходът не се сканира в момента: резултатът от сканирането не се записва.';
export const EXPENSE_RESCAN_NOT_AWAITING_MESSAGE = 'Наново се сканира само разход, който чака потвърждение.';
export const EXPENSE_NOT_AWAITING_MESSAGE = 'Разходът не чака потвърждение и не се променя.';
export const EXPENSE_TREATMENT_UNKNOWN_MESSAGE = 'Това третиране на ДДС не е за разход.';
export const EXPENSE_TREATMENT_TWICE_MESSAGE = 'Има два реда с една и съща ставка. Събери ги в един.';
export const EXPENSE_PROBLEM_GONE_MESSAGE = 'Това предупреждение вече го няма.';
export const EXPENSE_ERROR_NOT_DISMISSED_MESSAGE = 'Грешка не се маха с „Вярно е“: поправи полето.';

// The general note of an expense no scan has read, because the api has no key for the AI.
export const SCAN_OFF_NOTE: ScanNote = { field: null, severity: 'warning', text: 'Сканирането не е включено. Попълни разхода на ръка.' };

// The general note of an expense whose scan failed after its last attempt, or was refused by the model: the file is
// kept and the expense waits with empty fields.
export const SCAN_FAILED_NOTE: ScanNote = { field: null, severity: 'warning', text: 'Сканирането не успя. Сканирай наново или попълни на ръка.' };

/** The general note of a file longer than the scan reads: what was scanned is said, never passed over in silence. */
export function scanCutNote(pageCount: number, scannedPages: number): ScanNote {
  return { field: null, severity: 'warning', text: `Файлът има ${pageCount} страници. Сканирани са първите ${scannedPages}.` };
}

function isBlank(value: string | null): boolean {
  return value === null || value.trim() === '';
}

const clean = (value: string | null): string | null => (isBlank(value) ? null : (value ?? '').trim());
// A VAT number as it is compared: without spaces, in capitals.
const vatOf = (value: string | null): string | null => (isBlank(value) ? null : (value ?? '').replace(/\s/g, '').toUpperCase());

const sign = (currency: string): string => (currency === 'EUR' ? '€' : currency);
const money = (cents: number, currency: string): string => `${formatCents(cents)} ${sign(currency)}`;

// Whether the supplier is a Bulgarian one: its country says so.
const isBulgarian = (fields: ExpenseFields): boolean => fields.supplierCountry === HOME_COUNTRY;

/** The base and the VAT of the document: the sums of its lines; null while a line has no base, or there is no line. */
export function lineSums(lines: readonly ExpenseLine[]): { readonly netCents: number | null; readonly vatCents: number | null } {
  const nets = lines.map((line) => line.netCents);
  if (lines.length === 0 || nets.some((net) => net === null)) return { netCents: null, vatCents: null };
  return { netCents: sumCents(nets.map((net) => net ?? 0)), vatCents: sumCents(lines.map((line) => line.vatCents ?? 0)) };
}

/** The date the rate of an expense is for: the date of its tax event, and without one its date of issue. */
export function rateDateOf(fields: Pick<ExpenseFields, 'taxEventDate' | 'issueDate'>): string | null {
  return clean(fields.taxEventDate) ?? clean(fields.issueDate);
}

/**
 * The sums of the expense in euro, by the rate of the snapshot. Null while a line has no base or there is no line, and
 * for another currency without a rate: no sum is not a sum of 0,00.
 */
export function expenseEuro(snapshot: Pick<ExpenseSnapshot, 'fields' | 'rate'>): ExpenseEuro | null {
  const { fields, rate } = snapshot;
  const foreign = fields.currency !== EURO;
  if (fields.lines.length === 0 || fields.lines.some((line) => line.netCents === null) || (foreign && rate === null)) return null;
  const inEuro = (cents: number): number => (foreign && rate !== null ? eurCentsOf(cents, rate.rate) : cents);
  const lines = fields.lines.map((line) => ({ treatmentId: line.treatmentId, netEurCents: inEuro(line.netCents ?? 0), vatEurCents: inEuro(line.vatCents ?? 0) }));
  const netEurCents = sumCents(lines.map((line) => line.netEurCents));
  const vatEurCents = sumCents(lines.map((line) => line.vatEurCents));
  return { netEurCents, vatEurCents, grossEurCents: sumCents([netEurCents, vatEurCents]), lines, rate: foreign ? (rate?.rate ?? null) : null, rateDate: foreign ? (rate?.date ?? null) : null };
}

/** Whether the answer of VIES in the snapshot is for the supplier as the form has it now. */
function checkIsCurrent(check: SupplierCheck, fields: ExpenseFields): boolean {
  return check.eik === clean(fields.supplierEik) && check.vatNumber === vatOf(fields.supplierVatNumber) && check.country === clean(fields.supplierCountry);
}

const SUPPLIER_IDENTITY: readonly ExpenseTextField[] = ['supplierEik', 'supplierVatNumber', 'supplierCountry'];

// The id of what a check of the code flags: the check and its field. The id of a note of the scan: its field and text.
const checkId = (code: string, field: string | null): string => `${code}:${field ?? ''}`;
const noteId = (note: ScanNote): string => `note:${note.field ?? ''}:${note.text}`;

// Everything the code checks, before „Вярно е“ is taken into account.
function checks(snapshot: ExpenseSnapshot): ExpenseProblem[] {
  const { fields, today } = snapshot;
  const out: ExpenseProblem[] = [];
  const flag = (code: string, field: ExpenseFieldId | null, severity: ExpenseSeverity, text: string, more: Partial<ExpenseProblem> = {}): void => {
    out.push({ id: checkId(code, field), field, severity, text, fields: field === null ? [] : [field], ...more });
  };

  // What an expense is not confirmed without.
  if (isBlank(fields.supplierName)) flag('required', 'supplierName', 'error', 'Липсва доставчикът');
  if (isBlank(fields.number)) flag('required', 'number', 'error', 'Липсва номерът на документа');
  if (isBlank(fields.issueDate)) flag('required', 'issueDate', 'error', 'Липсва датата на издаване');
  if (fields.lines.length === 0) flag('required', 'lines', 'error', 'Липсва основата');
  fields.lines.forEach((line, place) => {
    if (line.netCents === null) flag('required', lineField(place, 'net'), 'error', 'Липсва основата');
  });
  if (fields.grossCents === null) flag('required', 'gross', 'error', 'Липсва общата сума');

  // The bases and the VAT of the lines against the total printed in the document.
  const sums = lineSums(fields.lines);
  if (sums.netCents !== null && sums.vatCents !== null && fields.grossCents !== null) {
    const sum = sumCents([sums.netCents, sums.vatCents]);
    if (sum !== fields.grossCents) {
      flag(
        'sum',
        'gross',
        'error',
        `Основите и ДДС по редовете дават ${money(sum, fields.currency)}, а общото в документа е ${money(fields.grossCents, fields.currency)}. Провери сумите по ставка.`,
        { fields: [...fields.lines.flatMap((_, place) => [lineField(place, 'net'), lineField(place, 'vat')]), 'gross'] },
      );
    }
  }

  if (fields.issueDate !== null && !isBlank(fields.issueDate) && fields.issueDate > today) {
    flag('future', 'issueDate', 'error', `Датата на издаване ${bgDate(fields.issueDate)} е в бъдещето. Провери годината.`);
  }

  // The recipient printed in the document against the own company: by the ЕИК, else by the VAT number. A name alone
  // is not compared: it is printed in too many ways.
  // Another currency without a rate of the ECB for its date: its sums in euro cannot be made.
  const rateDate = rateDateOf(fields);
  if (fields.currency !== EURO && rateDate !== null && snapshot.rate === null) {
    flag('no-rate', 'currency', 'error', `Няма курс на ЕЦБ за ${fields.currency} за ${bgDate(rateDate)}: сумите в евро не могат да се сметнат. Провери валутата и датата на данъчното събитие.`, {
      fields: ['currency', 'taxEventDate', 'issueDate'],
    });
  }

  const { recipient, company } = snapshot;
  if (recipient !== null) {
    const eik = clean(recipient.eik);
    const vat = vatOf(recipient.vatNumber);
    const other = eik !== null && company.eik !== null ? eik !== company.eik : vat !== null && company.vatNumber !== null ? vat !== vatOf(company.vatNumber) : false;
    if (other) {
      const who = [clean(recipient.name) === null ? null : `„${clean(recipient.name) ?? ''}“`, eik === null ? (vat === null ? null : `ДДС № ${vat}`) : `ЕИК ${eik}`].filter((part) => part !== null).join(', ');
      flag('recipient', null, 'error', `Получателят в документа е ${who}, а не тази фирма. Разходът може само да се отхвърли.`, { rejectOnly: true });
    }
  }

  const [duplicate] = snapshot.duplicates;
  if (duplicate !== undefined) {
    flag('duplicate', 'number', 'error', `Фирмата вече има разход от този доставчик с номер ${clean(fields.number) ?? ''}. Разходът може само да се отхвърли.`, {
      rejectOnly: true,
      expenseId: duplicate.id,
    });
  }

  // From here on: warnings.
  const number = clean(fields.number);
  if (number !== null && isBulgarian(fields) && !/^\d{10}$/.test(number)) {
    flag('number-digits', 'number', 'warning', `Номерът на фактура от български доставчик е десет цифри, а този е „${number}“. Провери го по снимката.`);
  }

  const eik = clean(fields.supplierEik);
  if (eik !== null && (isBulgarian(fields) || fields.supplierCountry === null) && !isValidEik(eik)) {
    flag('eik-digit', 'supplierEik', 'warning', 'ЕИК не минава проверката на контролната цифра. Провери го по снимката.');
  }
  const vat = vatOf(fields.supplierVatNumber);
  if (vat !== null && fields.supplierCountry !== null) {
    const prefix = vatPrefixOf(fields.supplierCountry);
    if (isBulgarian(fields)) {
      // BG and the ЕИК of a company (9 digits, with its check digit), or 10 digits of a person.
      const digits = vat.startsWith('BG') ? vat.slice(2) : null;
      if (digits === null || !(/^\d{10}$/.test(digits) || (/^\d{9}$/.test(digits) && isValidEik(digits)))) {
        flag('vat-digit', 'supplierVatNumber', 'warning', 'ДДС номерът не минава проверката на контролната цифра. Провери го по снимката.');
      }
    } else if (prefix !== null && !vat.startsWith(prefix)) {
      flag('vat-digit', 'supplierVatNumber', 'warning', `ДДС номер от тази държава започва с ${prefix}. Провери го по снимката.`);
    }
  }
  if (vat === null && fields.supplierCountry !== null && !isBulgarian(fields)) {
    flag('foreign-no-vat', 'supplierVatNumber', 'warning', 'Доставчик извън България без ДДС номер в документа. Провери дали го има на снимката.');
  }

  fields.lines.forEach((line, place) => {
    const treatment = snapshot.treatments.find((t) => t.id === line.treatmentId);
    if (treatment === undefined) return;
    if (line.netCents !== null) {
      const vatCents = line.vatCents ?? 0;
      const byRate = vatCentsOf(line.netCents, treatment.rateBp);
      if (vatCents !== byRate) {
        const text =
          treatment.rateBp === null
            ? `Ред „${treatment.title}“ няма ДДС, а тук пише ${money(vatCents, fields.currency)}.`
            : `ДДС ${money(vatCents, fields.currency)} не е ${formatRateBp(treatment.rateBp)} от основата ${money(line.netCents, fields.currency)}: по ставката е ${money(byRate, fields.currency)}.`;
        flag('vat-rate', lineField(place, 'vat'), 'warning', text, { fields: [lineField(place, 'treatment'), lineField(place, 'net'), lineField(place, 'vat')] });
      }
    }
    if (treatment.requiresProtocol117) {
      flag('protocol-117', lineField(place, 'treatment'), 'warning', 'Обратно начисляване: за този разход ще трябва протокол по чл. 117 ЗДДС.');
    }
  });

  // What the check of the supplier found.
  const check = snapshot.supplierCheck;
  if (check !== null && checkIsCurrent(check, fields)) {
    const asked: ExpenseFieldId = isBulgarian(fields) && eik !== null ? 'supplierEik' : 'supplierVatNumber';
    if (check.status === 'unavailable') {
      flag('vies-unavailable', asked, 'warning', 'VIES не отговаря: доставчикът не е проверен. Провери го по снимката.', { fields: SUPPLIER_IDENTITY });
    }
    if (check.status === 'not_found') {
      const text = isBulgarian(fields) ? 'Доставчикът не е намерен във VIES. Провери ЕИК по снимката.' : 'ДДС номерът не е намерен във VIES. Провери го по снимката.';
      flag('vies-not-found', asked, 'warning', text, { fields: SUPPLIER_IDENTITY });
    }
  }
  const { counterparty } = snapshot;
  const name = clean(fields.supplierName);
  if (counterparty !== null && name !== null && nameKey(name) !== nameKey(counterparty.name)) {
    flag('counterparty-name', 'supplierName', 'warning', `Контрагентът с този номер е записан като „${counterparty.name}“. Провери името по снимката.`, {
      fields: ['supplierName', ...SUPPLIER_IDENTITY],
    });
  }
  return out;
}

// A name as it is compared: the case, the quotes and the spaces do not count.
function nameKey(name: string): string {
  return name.toLowerCase().replace(/["'„“”«»]/g, '').replace(/\s+/g, ' ').trim();
}

function notes(snapshot: ExpenseSnapshot): ExpenseProblem[] {
  return snapshot.scanNotes.map((note) => ({
    id: noteId(note),
    field: note.field,
    severity: note.severity,
    text: note.text,
    fields: note.field === null ? [] : [note.field],
    ...(note.options === undefined ? {} : { options: note.options }),
    ...(note.rejectOnly === true ? { rejectOnly: true } : {}),
  }));
}

/** Everything flagged on an expense: the errors first, then the warnings, the checks of the code before the notes. */
export function expenseProblems(snapshot: ExpenseSnapshot): ExpenseProblem[] {
  // While the scan runs nothing is read yet, so nothing is flagged yet.
  if (snapshot.status === 'scanning') return [];
  const all = [...checks(snapshot), ...notes(snapshot)].filter((p) => p.severity === 'error' || !snapshot.dismissed.includes(p.id));
  return [...all.filter((p) => p.severity === 'error'), ...all.filter((p) => p.severity === 'warning')];
}

/** How many errors and how many warnings: what a block of „За проверка“ shows. */
export function problemCounts(problems: readonly ExpenseProblem[]): { readonly errors: number; readonly warnings: number } {
  const errors = problems.filter((p) => p.severity === 'error').length;
  return { errors, warnings: problems.length - errors };
}

// The fields two forms differ in. When the lines are other in number, every sum of a line counts as changed.
function changedFields(before: ExpenseFields, after: ExpenseFields): Set<string> {
  const changed = new Set<string>();
  for (const field of EXPENSE_TEXT_FIELDS) if (clean(before[field]) !== clean(after[field])) changed.add(field);
  if (before.kind !== after.kind) changed.add('kind');
  if (before.currency !== after.currency) changed.add('currency');
  if (before.grossCents !== after.grossCents) changed.add('gross');
  const places = Math.max(before.lines.length, after.lines.length);
  const reshaped = before.lines.length !== after.lines.length;
  if (reshaped) changed.add('lines');
  for (let place = 0; place < places; place += 1) {
    const a = before.lines[place];
    const b = after.lines[place];
    if (reshaped || a?.treatmentId !== b?.treatmentId) changed.add(lineField(place, 'treatment'));
    if (reshaped || a?.netCents !== b?.netCents) changed.add(lineField(place, 'net'));
    if (reshaped || a?.vatCents !== b?.vatCents) changed.add(lineField(place, 'vat'));
  }
  return changed;
}

function change(snapshot: ExpenseSnapshot, typed: ExpenseFields): ExpenseRefusal | ExpenseChanged {
  if (snapshot.status !== 'awaiting_confirmation') return { ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', message: EXPENSE_NOT_AWAITING_MESSAGE };
  const seen = new Set<string>();
  for (const [place, line] of typed.lines.entries()) {
    const field = `lines.${place}.treatmentId`;
    if (!snapshot.treatments.some((t) => t.id === line.treatmentId)) return { ok: false, code: 'VALIDATION_FAILED', message: EXPENSE_TREATMENT_UNKNOWN_MESSAGE, field };
    if (seen.has(line.treatmentId)) return { ok: false, code: 'VALIDATION_FAILED', message: EXPENSE_TREATMENT_TWICE_MESSAGE, field };
    seen.add(line.treatmentId);
  }

  // The values as they are kept: no empty texts, the VAT number without spaces; only a note names an invoice.
  const isNote = typed.kind !== 'invoice';
  const fields: ExpenseFields = {
    ...typed,
    ...Object.fromEntries(EXPENSE_TEXT_FIELDS.map((field) => [field, clean(typed[field])])),
    supplierVatNumber: vatOf(typed.supplierVatNumber),
    correctedNumber: isNote ? clean(typed.correctedNumber) : null,
    correctedIssueDate: isNote ? clean(typed.correctedIssueDate) : null,
  };
  const changed = changedFields(snapshot.fields, fields);
  const touches = (problem: { readonly fields: readonly string[] }): boolean => problem.fields.some((field) => changed.has(field));

  // A note to a field goes once a person changes the field; „Вярно е“ on a warning holds only while its fields stay.
  const scanNotes = snapshot.scanNotes.filter((note) => note.field === null || !changed.has(note.field));
  const before = [...checks(snapshot), ...notes(snapshot)];
  const dismissed = snapshot.dismissed.filter((id) => before.some((p) => p.id === id && !touches(p)));
  const fieldSources = { ...snapshot.fieldSources };
  for (const field of changed) fieldSources[field] = { ...fieldSources[field], changed: true };

  return { ok: true, fields, scanNotes, fieldSources, dismissed, ...lineSums(fields.lines), supplierChanged: SUPPLIER_IDENTITY.some((field) => changed.has(field)) };
}

function dismiss(snapshot: ExpenseSnapshot, problemId: string): ExpenseRefusal | ExpenseChanged {
  if (snapshot.status !== 'awaiting_confirmation') return { ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', message: EXPENSE_NOT_AWAITING_MESSAGE };
  const problem = expenseProblems(snapshot).find((p) => p.id === problemId);
  if (problem === undefined) return { ok: false, code: 'NOT_FOUND', message: EXPENSE_PROBLEM_GONE_MESSAGE };
  if (problem.severity === 'error') return { ok: false, code: 'VALIDATION_FAILED', message: EXPENSE_ERROR_NOT_DISMISSED_MESSAGE };
  // A note of the scan is taken off the expense; a check of the code is worked out at every read, so its id is kept.
  const isNote = snapshot.scanNotes.some((note) => noteId(note) === problemId);
  return {
    ok: true,
    fields: snapshot.fields,
    scanNotes: isNote ? snapshot.scanNotes.filter((note) => noteId(note) !== problemId) : snapshot.scanNotes,
    fieldSources: snapshot.fieldSources,
    dismissed: isNote ? snapshot.dismissed : [...snapshot.dismissed, problemId],
    ...lineSums(snapshot.fields.lines),
    supplierChanged: false,
  };
}

// „Потвърди“: only an expense that awaits a confirmation, and only with no error; the warnings do not stop it.
function confirm(snapshot: ExpenseSnapshot): ExpenseRefusal | ExpenseConfirmed {
  if (snapshot.status !== 'awaiting_confirmation') return { ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', message: EXPENSE_NOT_AWAITING_MESSAGE };
  const [error] = expenseProblems(snapshot).filter((p) => p.severity === 'error');
  if (error !== undefined) return { ok: false, code: 'EXPENSE_HAS_ERRORS', message: `Разходът не се потвърждава, докато има грешка: ${error.text}` };
  const euro = expenseEuro(snapshot);
  // With no error the lines have their bases and another currency has its rate.
  if (euro === null) throw new Error('An expense without errors has its sums in euro');
  const { fields } = snapshot;
  return {
    ok: true,
    supplier: { name: fields.supplierName, eik: fields.supplierEik, vatNumber: fields.supplierVatNumber, country: fields.supplierCountry, iban: fields.supplierIban },
    // What the scan read of the recipient; a form typed by hand has nothing read: the company itself.
    recipient: snapshot.recipient ?? snapshot.company,
    euro,
    counterpartyId: snapshot.counterparty?.id ?? null,
  };
}

export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'problems' }>): ExpenseFlagged;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'confirm' }>): ExpenseRefusal | ExpenseConfirmed;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'change' | 'dismiss' }>): ExpenseRefusal | ExpenseChanged;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'rescan' }>): ExpenseRefusal | ExpenseRescanned;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'scanResult' }>): ExpenseRefusal | ExpenseScanned;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'notScanned' }>): ExpenseRefusal | ExpenseNotScanned;
export function decideExpense(snapshot: ExpenseSnapshot, action: ExpenseAction): ExpenseRefusal | ExpenseFlagged | ExpenseChanged | ExpenseConfirmed | ExpenseRescanned | ExpenseScanned | ExpenseNotScanned {
  switch (action.type) {
    case 'problems':
      return { ok: true, problems: expenseProblems(snapshot) };
    case 'change':
      return change(snapshot, action.fields);
    case 'dismiss':
      return dismiss(snapshot, action.problemId);
    case 'confirm':
      return confirm(snapshot);
    case 'rescan':
      // A confirmed expense is scanned again by another rule (only what differs is shown): not here.
      if (snapshot.status !== 'awaiting_confirmation') return { ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', message: EXPENSE_RESCAN_NOT_AWAITING_MESSAGE };
      return { ok: true, status: 'scanning' };
    case 'scanResult': {
      if (snapshot.status !== 'scanning') return { ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', message: EXPENSE_NOT_SCANNED_MESSAGE };
      // A file longer than the scan reads: every expense of it says how much was scanned.
      const cut = action.pageCount > action.scannedPages ? [scanCutNote(action.pageCount, action.scannedPages)] : [];
      return {
        ok: true,
        expenses: scannedExpenses(snapshot, action).map((expense) => ({ ...expense, scanNotes: [...expense.scanNotes, ...cut], ...lineSums(expense.fields.lines) })),
      };
    }
    case 'notScanned': {
      if (snapshot.status !== 'scanning') return { ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', message: EXPENSE_NOT_SCANNED_MESSAGE };
      // Nothing is taken off the expense: what it held before a scan again stays, and why it was not scanned is said once.
      const said = [SCAN_FAILED_NOTE.text, SCAN_OFF_NOTE.text];
      return { ok: true, scanNotes: [...snapshot.scanNotes.filter((note) => !said.includes(note.text)), action.why === 'off' ? SCAN_OFF_NOTE : SCAN_FAILED_NOTE] };
    }
  }
}

// The one line under the group „Доставчик“: what the check of the supplier found. Null while there is nothing to say
// (no ЕИК, no VAT number and no country typed, or the check has not run for them yet).
export interface SupplierLine {
  readonly tone: 'ok' | 'warning' | 'muted';
  readonly text: string;
}

export function supplierLine(snapshot: ExpenseSnapshot): SupplierLine | null {
  const { fields, supplierCheck: check, counterparty } = snapshot;
  const known = counterparty === null ? 'Ще се добави като контрагент при потвърждението.' : `Вече е контрагент: „${counterparty.name}“.`;
  if (check === null || !checkIsCurrent(check, fields)) return counterparty === null ? null : { tone: 'ok', text: known };
  switch (check.status) {
    case 'found':
      return { tone: 'ok', text: `Намерен във VIES${isBlank(check.name ?? null) ? '' : `: ${check.name ?? ''}`}. ${known}` };
    case 'not_found':
      return { tone: 'warning', text: `Не е намерен във VIES: не е регистриран по ДДС или номерът е сгрешен. ${known}` };
    case 'unavailable':
      return { tone: 'warning', text: `VIES не отговаря: доставчикът не е проверен. ${known}` };
    case 'skipped':
      if (fields.supplierCountry !== null && !isEuCountry(fields.supplierCountry)) return { tone: 'muted', text: `Доставчик извън ЕС: няма проверка във VIES. ${known}` };
      return { tone: 'muted', text: `Няма ЕИК или ДДС номер за проверка във VIES. ${known}` };
  }
}

/**
 * What VIES is asked for the supplier of the form: the ЕИК of a Bulgarian one, else the VAT number of one from the EU.
 * Null: nothing to ask (a supplier outside the EU, or one without a number).
 */
export function viesQuestion(fields: ExpenseFields): { readonly kind: 'bg-eik'; readonly eik: string } | { readonly kind: 'vat-number'; readonly vatNumber: string } | null {
  const eik = clean(fields.supplierEik);
  const vat = vatOf(fields.supplierVatNumber);
  const country = fields.supplierCountry;
  if (country !== null && !isEuCountry(country)) return null;
  if ((country === HOME_COUNTRY || country === null) && eik !== null && isValidEik(eik)) return { kind: 'bg-eik', eik };
  if (vat !== null && /^[A-Z]{2}[A-Z0-9+*]{2,12}$/.test(vat)) return { kind: 'vat-number', vatNumber: vat };
  return null;
}

/** The ЕИК, the VAT number and the country an answer of VIES is kept for. */
export function supplierIdentity(fields: ExpenseFields): Pick<SupplierCheck, 'eik' | 'vatNumber' | 'country'> {
  return { eik: clean(fields.supplierEik), vatNumber: vatOf(fields.supplierVatNumber), country: clean(fields.supplierCountry) };
}

// The treatments a line by rate of an expense may carry (the reference table vat_treatments), in the order of the
// choice: a rate charged by a Bulgarian supplier, reverse charge for a supply from abroad with no VAT charged, and
// without VAT for an exempt supply or a supplier that is not registered.
export const EXPENSE_TREATMENT_CODES = ['expense_standard_20', 'expense_reduced_9', 'expense_zero_0', 'expense_reverse_charge', 'expense_no_vat'] as const;
