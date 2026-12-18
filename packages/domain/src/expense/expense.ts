import { BG_POSTAL_CODE, EU_COUNTRIES, EURO, LEV, EXPENSE_REJECT_REASONS, EXPENSE_REJECT_TEXT_MAX, EXPENSE_REJECT_TEXT_REQUIRED_MESSAGE, EXPENSE_TEXT_MAX, type ExpenseKind, type FxRateSource, type ExpenseRejectReason, type ExpenseStatus, HOME_COUNTRY, bgDate, isEuCountry, isLocalDate, isValidEik, vatPrefixOf } from '@invoicely/shared';
import { EURO_SINCE, LEV_PER_EURO, type PublishedRate, rateOn } from '../fx/index.ts';
import { crossCentsOf, eurCentsOf, formatCents, formatRateBp, sumCents, vatCentsOf } from '../money/index.ts';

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
  'supplierStreet',
  'supplierStreetNumber',
  'supplierCity',
  'supplierPostalCode',
  'supplierRegion',
  'recipientName',
  'recipientEik',
  'recipientVatNumber',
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
export type RateLinePart = 'treatment' | 'net' | 'vat';
export type ExpenseFieldId = ExpenseTextField | 'kind' | 'currency' | 'gross' | 'lines' | `line-${number}-${RateLinePart}`;

export function lineField(place: number, part: RateLinePart): ExpenseFieldId {
  return `line-${place}-${part}`;
}

// A note of the scan: to a field (why it is empty or doubtful) or, with no field, to the whole expense. `options` are
// the values the scan hesitates between.
export interface ScanNote {
  readonly field: string | null;
  readonly severity: ExpenseSeverity;
  readonly text: string;
  readonly options?: readonly string[];
  // The same values as the form holds them, in the order of `options` (a date 'YYYY-MM-DD', a sum in cents): without
  // them an option is the value itself.
  readonly values?: readonly string[];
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
  readonly values?: readonly string[];
  readonly fields: readonly string[];
  readonly rejectOnly?: boolean;
  readonly expenseId?: string;
}

// A line by rate: one for each rate or ground printed in the document, with its base and its VAT in cents of the
// currency of the document, as printed (ADR-0003: never worked out from items). Null: not typed yet.
export interface RateLine {
  readonly treatmentId: string;
  readonly netCents: number | null;
  readonly vatCents: number | null;
}

// What the form of an expense holds. The country is ISO 3166-1 alpha-2; the dates are 'YYYY-MM-DD'. The address of the
// supplier is in the parts a counterparty keeps it in. The recipient is the one the document prints (all three null:
// nothing was read of it). The kind and the currency are null until the scan reads them or a person chooses them:
// neither is guessed.
export interface ExpenseFields extends Readonly<Record<ExpenseTextField, string | null>> {
  readonly kind: ExpenseKind | null;
  readonly currency: string | null;
  readonly lines: readonly RateLine[];
  // The total printed in the document, in cents of its currency.
  readonly grossCents: number | null;
}

// A version of a VAT treatment an expense line may carry, with the days it is in force (validTo: the last one; null:
// no end).
export interface ExpenseTreatment {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly rateBp: number | null;
  readonly requiresProtocol117: boolean;
  readonly validFrom: string;
  readonly validTo: string | null;
}

// A side of the document as it is printed: the own company, or the recipient the form holds.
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

// Where the value of a field came from, kept next to it: what the scan read of it, and whether a person changed it
// since. `fromVatNumber`: an ЕИК that neither the scan read nor a person typed, the digits of the VAT number.
export interface FieldSource {
  readonly scanned?: string | null;
  readonly box?: { readonly page: number; readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
  readonly changed?: boolean;
  readonly fromVatNumber?: boolean;
}

// What a decision about an expense looks at.
export interface ExpenseSnapshot {
  readonly status: ExpenseStatus;
  // It was confirmed at some time: such an expense is never deleted or moved to another company.
  readonly everConfirmed: boolean;
  // Of an expense being scanned: it was confirmed at some time when „Сканирай наново“ was asked, so the scan replaces
  // nothing of it.
  readonly comparing: boolean;
  readonly fields: ExpenseFields;
  readonly scanNotes: readonly ScanNote[];
  readonly fieldSources: Readonly<Record<string, FieldSource>>;
  // The warnings a person marked „Вярно е“, by the id of the problem.
  readonly dismissed: readonly string[];
  // The versions of the treatments of an expense, each with its days: a line carries the one in force on the date
  // the rate is decided by (treatmentDateOf).
  readonly treatments: readonly ExpenseTreatment[];
  readonly company: ExpenseParty;
  // The other companies the person has an access to: an expense whose document names one of them is moved there.
  readonly otherCompanies: readonly (ExpenseParty & { readonly id: string })[];
  readonly supplierCheck: SupplierCheck | null;
  // The counterparty of the company with the ЕИК or the VAT number of the supplier, as the company has it. One outside
  // the EU keeps its number as a registration number and has no VAT number.
  readonly counterparty: { readonly id: string; readonly name: string; readonly vatNumber: string | null; readonly registrationNumber: string | null; readonly country: string } | null;
  // The other expenses of the company with the same supplier and number, not rejected.
  readonly duplicates: readonly { readonly id: string }[];
  // The rate of the ECB of the currency of the expense for the date of its tax event, and without one for its date of
  // issue (rateDateOf); the rate a confirmed expense keeps. Null: the expense is in euro, or there is no rate. The lev
  // does not need it: its rate is the fixed one (rateOf).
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
  /**
   * „Сканирай наново“: the expense is scanned again. The new scan takes the place of the values of one that awaits a
   * confirmation and was never confirmed; of one that was confirmed at some time it replaces nothing, and only what it
   * read otherwise is flagged.
   */
  | { readonly type: 'rescan' }
  /** „Отхвърли“, with the reason; the text is of the reason `other`. */
  | { readonly type: 'reject'; readonly reason: ExpenseRejectReason | null; readonly text: string | null }
  /** „Върни за проверка“ on a rejected expense, „Поправи“ on a confirmed one: it awaits a confirmation again. */
  | { readonly type: 'reopen' }
  /** „Изтрий“: only an expense that was never confirmed. */
  | { readonly type: 'delete' }
  /** „Премести във …“: into the company the document names as its recipient; only an expense that was never confirmed. */
  | { readonly type: 'move'; readonly companyId: string }
  /** The result of the scan: what the scan read of the file, for the expense being scanned. `pageCount`: the pages of the file. */
  | ({ readonly type: 'scanResult'; readonly pageCount: number } & ScanResultInput)
  /** No scan read the file: it failed after its last attempt or the model refused (`failed`), or the scan is not on (`off`). */
  | { readonly type: 'notScanned'; readonly why: 'failed' | 'off' };

export type ExpenseRefusalCode =
  | 'EXPENSE_NOT_AWAITING_CONFIRMATION'
  | 'EXPENSE_HAS_ERRORS'
  | 'EXPENSE_NOT_REOPENED'
  | 'EXPENSE_WAS_CONFIRMED'
  | 'EXPENSE_NOT_MOVED'
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND';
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

// The sums of an expense in euro, as those of a sale (ADR-0006: the base and the VAT of each rate are turned into euro
// by themselves, by the rate of the ECB, and the sums of the document are their sums, so the total in euro may differ
// by a cent from the printed total turned into euro). An expense in euro has them as they are, with no rate.
export interface ExpenseEuro {
  readonly netEurCents: number;
  readonly vatEurCents: number;
  readonly grossEurCents: number;
  readonly lines: readonly { readonly treatmentId: string; readonly netEurCents: number; readonly vatEurCents: number }[];
  // The rate (units of the currency for one euro) as the ECB published it, or the fixed one of the lev; the day it is
  // for, and where it comes from. All null for the euro.
  readonly rate: string | null;
  readonly rateDate: string | null;
  readonly rateSource: FxRateSource | null;
}

// The supplier as the form has it at the confirmation: the side of the document as printed, and what a new
// counterparty is made from.
export interface ConfirmedSupplier {
  readonly name: string | null;
  readonly eik: string | null;
  readonly vatNumber: string | null;
  // Always chosen: an expense without it is not confirmed.
  readonly country: string;
  readonly iban: string | null;
  // The address in the parts a counterparty keeps it in: a new counterparty takes them; one the company has keeps its own.
  readonly street: string | null;
  readonly streetNumber: string | null;
  readonly city: string | null;
  readonly postalCode: string | null;
  readonly region: string | null;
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

// What the result of a scan again of an expense that was confirmed at some time writes: none of its values. It awaits a confirmation as it
// was, and each field the new scan read otherwise carries a warning with the two values to choose from: `scanNotes`
// are those warnings and nothing else. `others`: a new expense for each other document of the file.
export interface ExpenseCompared {
  readonly ok: true;
  readonly compared: true;
  readonly scanNotes: readonly ScanNote[];
  readonly fieldSources: Readonly<Record<string, FieldSource>>;
  readonly others: ExpenseScanned['expenses'];
}

// „Сканирай наново“ is taken: the expense is being scanned. `compare`: it was confirmed at some time, so the scan
// replaces nothing.
export interface ExpenseRescanned {
  readonly ok: true;
  readonly status: 'scanning';
  readonly compare: boolean;
}

// „Отхвърли“ is taken: the expense is rejected, with its reason.
export interface ExpenseRejected {
  readonly ok: true;
  readonly status: 'rejected';
  readonly reason: ExpenseRejectReason;
  readonly text: string | null;
}

// „Върни за проверка“ or „Поправи“ is taken: the expense awaits a confirmation, with the values it has.
export interface ExpenseReopened {
  readonly ok: true;
  readonly status: 'awaiting_confirmation';
}

// „Изтрий“ is taken: the expense goes, and its file with it when no other expense is of it.
export interface ExpenseDeleted {
  readonly ok: true;
  readonly deleted: true;
}

// „Премести във …“ is taken: the expense and its file go to the company `companyId`.
export interface ExpenseMoved {
  readonly ok: true;
  readonly companyId: string;
}

// A file no scan read: the expense awaits a confirmation as it was, with the note that says why.
export interface ExpenseNotScanned {
  readonly ok: true;
  readonly scanNotes: readonly ScanNote[];
}

const NO_KIND_MESSAGE = 'Видът на документа не е прочетен. Избери го по снимката.';
const NO_CURRENCY_MESSAGE = 'Валутата не е прочетена от документа. Избери я по снимката.';
// The country of the supplier is never taken for Bulgaria: it decides what VIES is asked, the counterparty that is made
// and the checks of the numbers. The invoice prints the address of the supplier (ЗДДС чл. 114, ал. 1, т. 4), so a
// person can always choose it.
const NO_SUPPLIER_COUNTRY_MESSAGE = 'Липсва държавата на доставчика. Избери я по адреса му в документа.';
export const EXPENSE_NOT_SCANNED_MESSAGE = 'Разходът не се сканира в момента: резултатът от сканирането не се записва.';
export const EXPENSE_RESCAN_NOT_AWAITING_MESSAGE = 'Наново се сканира само разход, който чака потвърждение или е потвърден.';
export const EXPENSE_REJECT_NOT_AWAITING_MESSAGE = 'Отхвърля се само разход, който чака потвърждение. Потвърден разход първо се поправя.';
export const EXPENSE_REJECT_REASON_REQUIRED_MESSAGE = 'Избери причина за отхвърлянето.';
export const EXPENSE_NOT_REOPENED_MESSAGE = 'За проверка се връща само отхвърлен разход, а се поправя само потвърден.';
export const EXPENSE_DELETE_WAS_CONFIRMED_MESSAGE = 'Разход, който е бил потвърден, не се изтрива. Поправи го или го отхвърли.';
export const EXPENSE_DELETE_SCANNING_MESSAGE = 'Разходът се сканира в момента. Изтрий го, когато сканирането свърши.';
export const EXPENSE_MOVE_WAS_CONFIRMED_MESSAGE = 'Разход, който е бил потвърден, не се мести в друга фирма. Отхвърли го тук и качи файла в другата фирма.';
export const EXPENSE_MOVE_NOT_AWAITING_MESSAGE = 'В друга фирма се мести само разход, който чака потвърждение.';
export const EXPENSE_NOT_MOVED_MESSAGE = 'Разходът се мести само във фирмата, която документът сочи за получател, и само ако имаш достъп до нея.';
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

// A sum as a person reads it. Without a currency it carries no sign: none is assumed.
const money = (cents: number, currency: string | null): string => (currency === null ? formatCents(cents) : `${formatCents(cents)} ${currency === EURO ? '€' : currency}`);

// Whether the supplier is a Bulgarian one: its country says so.
const isBulgarian = (fields: ExpenseFields): boolean => fields.supplierCountry === HOME_COUNTRY;

/** The base and the VAT of the document: the sums of its lines; null while a line has no base, or there is no line. */
export function lineSums(lines: readonly RateLine[]): { readonly netCents: number | null; readonly vatCents: number | null } {
  const nets = lines.map((line) => line.netCents);
  if (lines.length === 0 || nets.some((net) => net === null)) return { netCents: null, vatCents: null };
  return { netCents: sumCents(nets.map((net) => net ?? 0)), vatCents: sumCents(lines.map((line) => line.vatCents ?? 0)) };
}

/** The date the rate of an expense is for: the date of its tax event, and without one its date of issue. */
export function rateDateOf(fields: Pick<ExpenseFields, 'taxEventDate' | 'issueDate'>): string | null {
  return clean(fields.taxEventDate) ?? clean(fields.issueDate);
}

/** The date the treatment of a line is decided by: the one of the rate (rateDateOf), and without a date today. */
export function treatmentDateOf(fields: Pick<ExpenseFields, 'taxEventDate' | 'issueDate'>, today: string): string {
  return rateDateOf(fields) ?? today;
}

/** The versions of the treatments in force on a day. */
export function treatmentsOn(treatments: readonly ExpenseTreatment[], day: string): ExpenseTreatment[] {
  return treatments.filter((treatment) => treatment.validFrom <= day && (treatment.validTo === null || treatment.validTo >= day));
}

// The rate the sums of the expense become euro by: the lev has its fixed rate on any date and is never looked up among
// the rates of the ECB; another currency has the rate of the snapshot.
function rateOf(snapshot: Pick<ExpenseSnapshot, 'fields' | 'rate'>): PublishedRate | null {
  const date = rateDateOf(snapshot.fields);
  return snapshot.fields.currency === LEV && date !== null ? rateOn([], { currency: LEV, date, today: date }) : snapshot.rate;
}

/**
 * The sums of the expense in euro, by the rate of the snapshot (of the lev, by its fixed rate): each line by the rate,
 * then summed (ADR-0006). Null while a line has no base or there is no line, and
 * for another currency without a rate: no sum is not a sum of 0,00.
 */
export function expenseEuro(snapshot: Pick<ExpenseSnapshot, 'fields' | 'rate'>): ExpenseEuro | null {
  const { fields } = snapshot;
  const rate = rateOf(snapshot);
  // Without a currency nothing is turned into euro.
  if (fields.currency === null) return null;
  const foreign = fields.currency !== EURO;
  if (fields.lines.length === 0 || fields.lines.some((line) => line.netCents === null) || (foreign && rate === null)) return null;
  // Before the euro the tax base in another currency was its value in leva, by the rate of the ECB to the euro and the
  // fixed one of the lev (ЗДДС чл. 26, ал. 6 until 31.12.2025), to the stotinka; the leva become euro by the fixed rate
  // (ЗВЕРБ чл. 12, 13). From 1.1.2026 the currency becomes euro by the rate of the ECB at once. What counts is the day
  // the tax became due, not the day of the rate: a tax event on 1.1.2026 takes the rate of 31.12.2025 straight to euro.
  const taxDay = rateDateOf(fields);
  const throughLeva = fields.currency !== LEV && taxDay !== null && taxDay < EURO_SINCE;
  const inEuro = (cents: number): number => {
    if (!foreign || rate === null) return cents;
    return throughLeva ? eurCentsOf(crossCentsOf(cents, rate.rate, LEV_PER_EURO), LEV_PER_EURO) : eurCentsOf(cents, rate.rate);
  };
  const lines = fields.lines.map((line) => ({ treatmentId: line.treatmentId, netEurCents: inEuro(line.netCents ?? 0), vatEurCents: inEuro(line.vatCents ?? 0) }));
  const netEurCents = sumCents(lines.map((line) => line.netEurCents));
  const vatEurCents = sumCents(lines.map((line) => line.vatEurCents));
  return { netEurCents, vatEurCents, grossEurCents: sumCents([netEurCents, vatEurCents]), lines, rate: foreign ? (rate?.rate ?? null) : null, rateDate: foreign ? (rate?.date ?? null) : null, rateSource: foreign ? (rate?.source ?? null) : null };
}

/** Whether the answer of VIES in the snapshot is for the supplier as the form has it now. */
function checkIsCurrent(check: SupplierCheck, fields: ExpenseFields): boolean {
  return check.eik === clean(fields.supplierEik) && check.vatNumber === vatOf(fields.supplierVatNumber) && check.country === clean(fields.supplierCountry);
}

const SUPPLIER_IDENTITY: readonly ExpenseTextField[] = ['supplierEik', 'supplierVatNumber', 'supplierCountry'];

const ADDRESS: readonly ExpenseTextField[] = ['supplierStreet', 'supplierStreetNumber', 'supplierCity', 'supplierPostalCode', 'supplierRegion'];
// The two sides of a document, each with its ЕИК and its VAT number.
const SIDES = [
  { eik: 'supplierEik', vatNumber: 'supplierVatNumber' },
  { eik: 'recipientEik', vatNumber: 'recipientVatNumber' },
] as const satisfies readonly { readonly eik: ExpenseTextField; readonly vatNumber: ExpenseTextField }[];

/**
 * The ЕИК a VAT number says: the VAT number of a Bulgarian company is BG and its ЕИК, nine digits. Ten digits are a
 * person (ЕГН, ЛНЧ), and a number of another country says no ЕИК: null.
 */
export function eikOfVatNumber(vatNumber: string | null): string | null {
  const match = /^BG(\d{9})$/.exec(vatOf(vatNumber) ?? '');
  return match?.[1] ?? null;
}

// A document that prints a Bulgarian company with its VAT number and no ЕИК: the ЕИК is the digits of the VAT number,
// and its source says so. An ЕИК that is there (read or typed) is never replaced. `follows`: the ЕИК of that field is
// one that came from the VAT number before and no person touched it, so it follows the VAT number as it is now.
function withEikOfVatNumber(fields: ExpenseFields, sources: Record<string, FieldSource>, follows: (field: ExpenseTextField) => boolean = () => false): ExpenseFields {
  const filled: Partial<Record<ExpenseTextField, string | null>> = {};
  for (const side of SIDES) {
    if (clean(fields[side.eik]) !== null && !follows(side.eik)) continue;
    const eik = eikOfVatNumber(fields[side.vatNumber]);
    filled[side.eik] = eik;
    if (eik === null) delete sources[side.eik];
    else sources[side.eik] = { fromVatNumber: true };
  }
  return { ...fields, ...filled };
}

const RECIPIENT: readonly ExpenseTextField[] = ['recipientName', 'recipientEik', 'recipientVatNumber'];

/** The recipient the form holds, as the document prints it; null when nothing of it is there. */
export function recipientOf(fields: Pick<ExpenseFields, 'recipientName' | 'recipientEik' | 'recipientVatNumber'>): ExpenseParty | null {
  const recipient = { name: clean(fields.recipientName), eik: clean(fields.recipientEik), vatNumber: vatOf(fields.recipientVatNumber) };
  return recipient.name === null && recipient.eik === null && recipient.vatNumber === null ? null : recipient;
}

// The recipient printed in the document when it is not the own company (by the ЕИК, else by the VAT number), with its
// numbers as they are compared and the field it differs at; null when it is the own company, or nothing says it is
// another. A name alone is not compared: it is printed in too many ways.
function otherRecipient(snapshot: Pick<ExpenseSnapshot, 'fields' | 'company'>): (ExpenseParty & { readonly field: ExpenseTextField }) | null {
  const recipient = recipientOf(snapshot.fields);
  const { company } = snapshot;
  if (recipient === null) return null;
  const { eik, vatNumber: vat } = recipient;
  const byEik = eik !== null && company.eik !== null;
  const other = byEik ? eik !== company.eik : vat !== null && company.vatNumber !== null ? vat !== vatOf(company.vatNumber) : false;
  return other ? { ...recipient, field: byEik ? 'recipientEik' : 'recipientVatNumber' } : null;
}

/**
 * The company an expense may be moved to: the one its document names as the recipient, among the other companies the
 * person has an access to. Null: there is none, or the expense is not one that is moved (it does not await a
 * confirmation, or it was confirmed at some time).
 */
export function moveTargetOf(snapshot: Pick<ExpenseSnapshot, 'status' | 'everConfirmed' | 'fields' | 'company' | 'otherCompanies'>): { readonly id: string; readonly name: string } | null {
  if (snapshot.status !== 'awaiting_confirmation' || snapshot.everConfirmed) return null;
  const other = otherRecipient(snapshot);
  if (other === null) return null;
  const found = snapshot.otherCompanies.find((company) => (other.eik !== null ? company.eik === other.eik : other.vatNumber !== null && vatOf(company.vatNumber) === other.vatNumber));
  return found === undefined ? null : { id: found.id, name: found.name ?? '' };
}

/**
 * The reason „Отхвърли“ offers first: what is flagged says it. A document that is not an invoice, a recipient that is
 * another company, a duplicate; null when nothing says why the expense would be rejected.
 */
export function suggestedRejectReason(snapshot: ExpenseSnapshot): ExpenseRejectReason | null {
  if (snapshot.status !== 'awaiting_confirmation') return null;
  if (snapshot.scanNotes.some((note) => note.rejectOnly === true)) return 'not_invoice';
  if (otherRecipient(snapshot) !== null) return 'not_ours';
  return snapshot.duplicates.length > 0 ? 'duplicate' : null;
}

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
  if (isBlank(fields.supplierCountry)) flag('required', 'supplierCountry', 'error', NO_SUPPLIER_COUNTRY_MESSAGE);
  // A kind and a currency nobody read or chose are not taken as the usual ones.
  if (fields.kind === null) flag('required', 'kind', 'error', NO_KIND_MESSAGE);
  if (isBlank(fields.number)) flag('required', 'number', 'error', 'Липсва номерът на документа');
  if (isBlank(fields.issueDate)) flag('required', 'issueDate', 'error', 'Липсва датата на издаване');
  if (fields.currency === null) flag('required', 'currency', 'error', NO_CURRENCY_MESSAGE);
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

  // Another currency without a rate of the ECB for its date: its sums in euro cannot be made. The lev always has its
  // fixed rate.
  const rateDate = rateDateOf(fields);
  if (fields.currency !== null && fields.currency !== EURO && rateDate !== null && rateOf(snapshot) === null) {
    flag('no-rate', 'currency', 'error', `Няма курс на ЕЦБ за ${fields.currency} за ${bgDate(rateDate)}: сумите в евро не могат да се сметнат. Провери валутата и датата на данъчното събитие.`, {
      fields: ['currency', 'taxEventDate', 'issueDate'],
    });
  }

  const other = otherRecipient(snapshot);
  if (other !== null) {
    const who = [clean(other.name) === null ? null : `„${clean(other.name) ?? ''}“`, other.eik === null ? (other.vatNumber === null ? null : `ДДС № ${other.vatNumber}`) : `ЕИК ${other.eik}`].filter((part) => part !== null).join(', ');
    const target = moveTargetOf(snapshot);
    const way = target === null ? 'отхвърли разхода' : `отхвърли разхода или го премести във „${target.name}“`;
    // The recipient is a field of the form: the scan may have misread it, and then a person corrects it. While it is
    // another company the expense is not confirmed.
    flag('recipient', other.field, 'error', `Получателят в документа е ${who}, а не тази фирма. Ако сканирането го е прочело грешно, поправи го по снимката. Ако документът е за друга фирма, ${way}.`, {
      fields: RECIPIENT,
    });
  }

  // The address goes to the new counterparty the confirmation makes, and a Bulgarian counterparty is kept only with a
  // postal code of four digits. A supplier the company has as a counterparty keeps its own address.
  const postalCode = clean(fields.supplierPostalCode);
  if (snapshot.counterparty === null && postalCode !== null && (isBulgarian(fields) || fields.supplierCountry === null) && !BG_POSTAL_CODE.test(postalCode)) {
    flag('postal-code', 'supplierPostalCode', 'error', `Пощенският код в България е четири цифри, а тук е „${postalCode}“. Поправи го по снимката или го изтрий: с него се записва новият контрагент.`);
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
  // The VAT number of a Bulgarian company is BG and its ЕИК (of a branch: the first nine of its thirteen digits).
  for (const side of SIDES) {
    const printed = clean(fields[side.eik]);
    const said = eikOfVatNumber(fields[side.vatNumber]);
    if (printed !== null && said !== null && /^(\d{9}|\d{13})$/.test(printed) && printed.slice(0, 9) !== said) {
      flag('eik-vat', side.eik, 'warning', `ЕИК ${printed} не е цифрите на ДДС номера ${vatOf(fields[side.vatNumber]) ?? ''}, а на българска фирма двете са еднакви. Провери ги по снимката.`, { fields: [side.eik, side.vatNumber] });
    }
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

  const treatmentDate = treatmentDateOf(fields, today);
  const inForce = treatmentsOn(snapshot.treatments, treatmentDate);
  fields.lines.forEach((line, place) => {
    const treatment = snapshot.treatments.find((t) => t.id === line.treatmentId);
    if (treatment === undefined) return;
    if (!inForce.includes(treatment)) {
      flag('treatment-date', lineField(place, 'treatment'), 'error', `Ставката „${treatment.title}“ не важи за ${bgDate(treatmentDate)}, датата, по която се решава ставката. Провери датата на данъчното събитие или избери ставката отново.`, {
        fields: [lineField(place, 'treatment'), 'taxEventDate', 'issueDate'],
      });
    }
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
  // The VAT number and the country of the document against the ones the counterparty is kept with. A counterparty kept
  // by a registration number (one outside the EU) has no VAT number to compare.
  if (counterparty !== null && counterparty.registrationNumber === null && vat !== counterparty.vatNumber) {
    const kept = counterparty.vatNumber === null ? 'без ДДС номер' : `с ДДС номер ${counterparty.vatNumber}`;
    flag('counterparty-vat', 'supplierVatNumber', 'warning', `Контрагентът с този ЕИК е записан ${kept}, а в документа ${vat === null ? 'няма' : `е ${vat}`}. Провери го по снимката.`, {
      fields: SUPPLIER_IDENTITY,
    });
  }
  const country = clean(fields.supplierCountry);
  if (counterparty !== null && country !== null && country !== counterparty.country) {
    flag('counterparty-country', 'supplierCountry', 'warning', `Контрагентът с този номер е записан с държава ${countryText(counterparty.country)}, а в документа е ${countryText(country)}. Провери я по снимката.`, {
      fields: SUPPLIER_IDENTITY,
    });
  }
  return out;
}

// A country as a person reads it: a member state of the EU by its name, another one by its code.
const countryText = (code: string): string => EU_COUNTRIES.find((country) => country.code === code)?.name ?? code;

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
    ...(note.values === undefined ? {} : { values: note.values }),
    ...(note.rejectOnly === true ? { rejectOnly: true } : {}),
  }));
}

/** Everything flagged on an expense: the errors first, then the warnings, the checks of the code before the notes. */
export function expenseProblems(snapshot: ExpenseSnapshot): ExpenseProblem[] {
  // While the scan runs nothing is read yet, so nothing is flagged yet.
  if (snapshot.status === 'scanning') return [];
  const said = notes(snapshot);
  // A document that is not an invoice or a note is only rejected: what an invoice is checked for says nothing of it.
  const notInvoice = said.filter((p) => p.rejectOnly === true);
  if (notInvoice.length > 0) return notInvoice;
  const checked = checks(snapshot);
  // A recipient that is another company is said by the code; a note of the scan on its fields would say it again.
  const recipientFlagged = checked.some((p) => p.id.startsWith('recipient:'));
  const all = [...checked, ...said.filter((p) => !(recipientFlagged && p.field !== null && (RECIPIENT as readonly string[]).includes(p.field)))].filter(
    (p) => p.severity === 'error' || !snapshot.dismissed.includes(p.id),
  );
  return [...all.filter((p) => p.severity === 'error'), ...all.filter((p) => p.severity === 'warning')];
}

/** How many errors and how many warnings: what a block of „За проверка“ shows. */
export function problemCounts(problems: readonly ExpenseProblem[]): { readonly errors: number; readonly warnings: number } {
  const errors = problems.filter((p) => p.severity === 'error').length;
  return { errors, warnings: problems.length - errors };
}

// The fields two forms differ in. When the lines are other in number, every sum of a line counts as changed; a change
// of any line is a change of the lines as a whole too (what a new scan says of the lines goes with it).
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
  if ([...changed].some((field) => field.startsWith('line-'))) changed.add('lines');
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

  // The values as they are kept: no empty texts, the VAT numbers without spaces; only a note names an invoice.
  const isNote = typed.kind === 'credit_note' || typed.kind === 'debit_note';
  const asTyped: ExpenseFields = {
    ...typed,
    ...Object.fromEntries(EXPENSE_TEXT_FIELDS.map((field) => [field, clean(typed[field])])),
    supplierVatNumber: vatOf(typed.supplierVatNumber),
    recipientVatNumber: vatOf(typed.recipientVatNumber),
    correctedNumber: isNote ? clean(typed.correctedNumber) : null,
    correctedIssueDate: isNote ? clean(typed.correctedIssueDate) : null,
  };
  // What the person changed, before anything is filled for him: an ЕИК that is empty, or came from the VAT number and
  // was left as it was, is the digits of the VAT number as it is now.
  const typedOver = changedFields(snapshot.fields, asTyped);
  const fieldSources = { ...snapshot.fieldSources };
  const fields = withEikOfVatNumber(asTyped, fieldSources, (field) => snapshot.fieldSources[field]?.fromVatNumber === true && !typedOver.has(field));
  const changed = changedFields(snapshot.fields, fields);
  const touches = (problem: { readonly fields: readonly string[] }): boolean => problem.fields.some((field) => changed.has(field));

  // A note to a field goes once a person changes the field; „Вярно е“ on a warning holds only while its fields stay.
  const scanNotes = snapshot.scanNotes.filter((note) => note.field === null || !changed.has(note.field));
  const before = [...checks(snapshot), ...notes(snapshot)];
  const dismissed = snapshot.dismissed.filter((id) => before.some((p) => p.id === id && !touches(p)));
  // A field a person changed says so; one that was filled for him (the ЕИК from the VAT number) is not his change.
  for (const field of typedOver) {
    if (fieldSources[field]?.fromVatNumber === true && fields[field as ExpenseTextField] !== asTyped[field as ExpenseTextField]) continue;
    const kept: { -readonly [K in keyof FieldSource]: FieldSource[K] } = { ...fieldSources[field] };
    delete kept.fromVatNumber;
    fieldSources[field] = { ...kept, changed: true };
  }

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
  // With no error the supplier has its country.
  const country = clean(fields.supplierCountry);
  if (country === null) throw new Error('An expense without errors has the country of its supplier');
  return {
    ok: true,
    supplier: {
      name: fields.supplierName, eik: fields.supplierEik, vatNumber: fields.supplierVatNumber, country, iban: fields.supplierIban,
      street: clean(fields.supplierStreet), streetNumber: clean(fields.supplierStreetNumber), city: clean(fields.supplierCity), postalCode: clean(fields.supplierPostalCode), region: clean(fields.supplierRegion),
    },
    // The recipient the form holds, as the document prints it; a form with none of it: the company itself.
    recipient: recipientOf(fields) ?? snapshot.company,
    euro,
    counterpartyId: snapshot.counterparty?.id ?? null,
  };
}

export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'problems' }>): ExpenseFlagged;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'confirm' }>): ExpenseRefusal | ExpenseConfirmed;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'change' | 'dismiss' }>): ExpenseRefusal | ExpenseChanged;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'rescan' }>): ExpenseRefusal | ExpenseRescanned;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'scanResult' }>): ExpenseRefusal | ExpenseScanned | ExpenseCompared;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'reject' }>): ExpenseRefusal | ExpenseRejected;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'reopen' }>): ExpenseRefusal | ExpenseReopened;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'delete' }>): ExpenseRefusal | ExpenseDeleted;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'move' }>): ExpenseRefusal | ExpenseMoved;
export function decideExpense(snapshot: ExpenseSnapshot, action: Extract<ExpenseAction, { type: 'notScanned' }>): ExpenseRefusal | ExpenseNotScanned;
export function decideExpense(
  snapshot: ExpenseSnapshot,
  action: ExpenseAction,
): ExpenseRefusal | ExpenseFlagged | ExpenseChanged | ExpenseConfirmed | ExpenseRescanned | ExpenseScanned | ExpenseCompared | ExpenseNotScanned | ExpenseRejected | ExpenseReopened | ExpenseDeleted | ExpenseMoved {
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
      if (snapshot.status !== 'awaiting_confirmation' && snapshot.status !== 'confirmed') return { ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', message: EXPENSE_RESCAN_NOT_AWAITING_MESSAGE };
      // Nothing of an expense that was confirmed at some time is replaced by a scan, also after „Поправи“: only what
      // the scan read otherwise is flagged.
      return { ok: true, status: 'scanning', compare: snapshot.status === 'confirmed' || snapshot.everConfirmed };
    case 'scanResult': {
      if (snapshot.status !== 'scanning') return { ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', message: EXPENSE_NOT_SCANNED_MESSAGE };
      // A file longer than the scan reads: every expense of it says how much was scanned.
      const cut = action.pageCount > action.scannedPages ? [scanCutNote(action.pageCount, action.scannedPages)] : [];
      const withSums = (expense: ScannedExpense) => ({ ...expense, scanNotes: [...expense.scanNotes, ...cut], ...lineSums(expense.fields.lines) });
      const [own, ...others] = scannedDocuments(action);
      if (snapshot.comparing && own !== undefined) {
        const differences = differencesOf(snapshot, expenseOf(snapshot, own, givenPages(action)));
        return { ok: true, compared: true, scanNotes: [...differences.scanNotes, ...cut], fieldSources: differences.fieldSources, others: others.map((document) => withSums(expenseOf(snapshot, document, givenPages(action)))) };
      }
      return { ok: true, expenses: scannedExpenses(snapshot, action).map(withSums) };
    }
    case 'reject': {
      if (snapshot.status !== 'awaiting_confirmation') return { ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', message: EXPENSE_REJECT_NOT_AWAITING_MESSAGE };
      const { reason } = action;
      if (reason === null || !EXPENSE_REJECT_REASONS.includes(reason)) return { ok: false, code: 'VALIDATION_FAILED', message: EXPENSE_REJECT_REASON_REQUIRED_MESSAGE, field: 'reason' };
      const text = clean(action.text);
      if (reason === 'other' && text === null) return { ok: false, code: 'VALIDATION_FAILED', message: EXPENSE_REJECT_TEXT_REQUIRED_MESSAGE, field: 'text' };
      if (text !== null && text.length > EXPENSE_REJECT_TEXT_MAX) return { ok: false, code: 'VALIDATION_FAILED', message: `Най-много ${EXPENSE_REJECT_TEXT_MAX} знака.`, field: 'text' };
      // Only „друго“ is said with a text: each other reason says itself.
      return { ok: true, status: 'rejected', reason, text: reason === 'other' ? text : null };
    }
    case 'reopen':
      if (snapshot.status !== 'rejected' && snapshot.status !== 'confirmed') return { ok: false, code: 'EXPENSE_NOT_REOPENED', message: EXPENSE_NOT_REOPENED_MESSAGE };
      return { ok: true, status: 'awaiting_confirmation' };
    case 'delete':
      if (snapshot.everConfirmed || snapshot.status === 'confirmed') return { ok: false, code: 'EXPENSE_WAS_CONFIRMED', message: EXPENSE_DELETE_WAS_CONFIRMED_MESSAGE };
      if (snapshot.status === 'scanning') return { ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', message: EXPENSE_DELETE_SCANNING_MESSAGE };
      return { ok: true, deleted: true };
    case 'move': {
      if (snapshot.everConfirmed || snapshot.status === 'confirmed') return { ok: false, code: 'EXPENSE_WAS_CONFIRMED', message: EXPENSE_MOVE_WAS_CONFIRMED_MESSAGE };
      if (snapshot.status !== 'awaiting_confirmation') return { ok: false, code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', message: EXPENSE_MOVE_NOT_AWAITING_MESSAGE };
      if (moveTargetOf(snapshot)?.id !== action.companyId) return { ok: false, code: 'EXPENSE_NOT_MOVED', message: EXPENSE_NOT_MOVED_MESSAGE };
      return { ok: true, companyId: action.companyId };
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
// knows it, a note when it is empty or doubtful, and the values the scan hesitates between, each as `value` is given
// (a sum in cents, a date 'YYYY-MM-DD').
export interface Scanned<Value> {
  readonly value: Value | null;
  readonly box: ScannedBox | null;
  readonly note: string | null;
  readonly options?: readonly Value[] | undefined;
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
    // The address as printed, on one line.
    readonly address: Scanned<string>;
    // The same address in the parts a counterparty keeps it in; a part the scan cannot tell is empty.
    readonly street: Scanned<string>;
    readonly streetNumber: Scanned<string>;
    readonly city: Scanned<string>;
    readonly postalCode: Scanned<string>;
    readonly region: Scanned<string>;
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
  // The address of the supplier as printed, on one line: kept in the snapshot of the supplier as it is. The form holds
  // the parts the scan gave of it; the line itself is never split by the code.
  readonly supplierAddress: string | null;
}

export interface ScanResultInput {
  readonly documents: readonly ScannedDocument[];
  // How many pages the scan was given.
  readonly scannedPages: number;
  // Which pages those were, when they are not the first `scannedPages` of the file: an expense that came from another
  // company has only its own pages of the file here.
  readonly pageNumbers?: readonly number[] | undefined;
  // The pages the expense had before this scan; null: it has none yet (its first scan).
  readonly ownPages: readonly number[] | null;
  // The pages of the other expenses of the same file: a document on them is theirs, and is left to them.
  readonly takenPages: readonly number[];
}

const blank = (value: string | null): string | null => (value === null || value.trim() === '' ? null : value.trim());

// A note that speaks of the sums both in leva and in euro and voices no doubt. Next to a currency the scan read with
// nothing to choose from (leva or euro) it only says that the other currency is printed for information: it adds
// nothing. A note that doubts which of the two the document is in is kept.
function isDualDisplayNote(note: string | null): boolean {
  const text = blank(note);
  return text !== null && /лев|лв|BGN/i.test(text) && /евро|EUR|€/i.test(text) && !/не личи|не е ясн|неясн|не се знае|може би|(^|\s)или\s|\?/i.test(text);
}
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
const SAME_RATE_NOTE = 'В документа има два реда с тази ставка: събрани са в един. Провери сумите по снимката.';

// One expense of one document of the scan.
// The pages a scan was given.
const givenPages = (input: Pick<ScanResultInput, 'scannedPages' | 'pageNumbers'>): readonly number[] => input.pageNumbers ?? Array.from({ length: input.scannedPages }, (_, at) => at + 1);

// `given`: the pages the scan was given.
function expenseOf(snapshot: ExpenseSnapshot, document: ScannedDocument, given: readonly number[]): ScannedExpense {
  const scanNotes: ScanNote[] = [];
  const fieldSources: Record<string, FieldSource> = {};

  // The currency is read before the sums: a sum to choose from is shown in it.
  const currencyRead = compact(document.currency.value);
  const currency = currencyRead !== null && /^[A-Z]{3}$/.test(currencyRead) ? currencyRead : null;

  // A value the scan hesitates at, as a person reads it (`show`) and as the form holds it (`value`).
  interface Choice {
    readonly show: string;
    readonly value: string;
  }
  // A field of the form takes what the scan read of it: `kept` is the value the form holds (null when the read one
  // does not fit the form, with `refusal` as its note), `read` what is kept as read. `choices` are the values the scan
  // hesitates between that the form can hold: fewer than two are nothing to choose between.
  const take = (field: string, scanned: Scanned<unknown>, kept: unknown, read: string | null, refusal: string | null = null, choices: readonly Choice[] = []): void => {
    if (read !== null || scanned.box !== null || scanned.note !== null) fieldSources[field] = { scanned: read, box: scanned.box };
    const text = blank(scanned.note) ?? (kept === null && read !== null ? refusal : null);
    if (text === null) return;
    const distinct = choices.filter((choice, at) => choices.findIndex((other) => other.value === choice.value) === at);
    const chosen = distinct.length < 2 ? {} : distinct.some((choice) => choice.show !== choice.value) ? { options: distinct.map((choice) => choice.show), values: distinct.map((choice) => choice.value) } : { options: distinct.map((choice) => choice.value) };
    scanNotes.push({ field, severity: 'warning', text, ...chosen });
  };
  // The values a text is chosen from: each as it is kept (`tidy`); one the form cannot hold (`fits`) is dropped, never
  // guessed.
  const choicesOf = (scanned: Scanned<string>, tidy: (value: string | null) => string | null, fits: (value: string) => boolean = () => true, show: (value: string) => string = (value) => value): Choice[] =>
    (scanned.options ?? []).map(tidy).filter((option): option is string => option !== null && fits(option)).map((value) => ({ show: show(value), value }));

  const text = (field: ExpenseTextField, scanned: Scanned<string>, tidy: (value: string | null) => string | null = blank): string | null => {
    const read = tidy(scanned.value);
    const max = field in EXPENSE_TEXT_MAX ? EXPENSE_TEXT_MAX[field as keyof typeof EXPENSE_TEXT_MAX] : null;
    const kept = read !== null && max !== null && read.length > max ? null : read;
    take(field, scanned, kept, read, TOO_LONG_NOTE, choicesOf(scanned, tidy, (option) => max === null || option.length <= max));
    return kept;
  };
  const date = (field: ExpenseTextField, scanned: Scanned<string>): string | null => {
    const read = blank(scanned.value);
    const kept = read !== null && isLocalDate(read) ? read : null;
    take(field, scanned, kept, read, NOT_A_DATE_NOTE, choicesOf(scanned, blank, isLocalDate, bgDate));
    return kept;
  };
  const cents = (field: string, scanned: Scanned<number>): number | null => {
    const kept = scanned.value !== null && Number.isSafeInteger(scanned.value) ? scanned.value : null;
    const choices = (scanned.options ?? []).filter((option) => Number.isSafeInteger(option)).map((option) => ({ show: money(option, currency), value: String(option) }));
    take(field, scanned, kept, kept === null ? null : formatCents(kept), null, choices);
    return kept;
  };

  const { supplier } = document;
  const countryRead = compact(supplier.country.value);
  const supplierCountry = countryRead !== null && /^[A-Z]{2}$/.test(countryRead) ? countryRead : null;
  take('supplierCountry', supplier.country, supplierCountry, countryRead, NOT_A_COUNTRY_NOTE, choicesOf(supplier.country, compact, (option) => /^[A-Z]{2}$/.test(option)));

  // The lines by rate: one for each treatment, in the version in force on the date the scan read (a code with no
  // version then takes the one of today, and the rule flags the line). A line whose rate the scan did not name is not
  // guessed: it is said.
  const readDate = (scanned: Scanned<string>): string | null => {
    const value = blank(scanned.value);
    return value !== null && isLocalDate(value) ? value : null;
  };
  const treatmentDate = treatmentDateOf({ taxEventDate: readDate(document.taxEventDate), issueDate: readDate(document.issueDate) }, snapshot.today);
  const lines: RateLine[] = [];
  const general: ScanNote[] = [];
  for (const line of document.rateLines) {
    const code = blank(line.treatment.value);
    const ofCode = (day: string): ExpenseTreatment | undefined => treatmentsOn(snapshot.treatments, day).find((one) => one.code === code);
    const treatment = ofCode(treatmentDate) ?? ofCode(snapshot.today);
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

  // A document that is not an invoice or a note has no kind: it is only rejected.
  const kind = document.notInvoice === null ? document.kind.value : null;
  take('kind', document.kind, kind, kind);
  // A document in leva and in euro is in the currency it is in, the other being for information (ADR-0006). A note of
  // the scan that only says so, next to that currency read with nothing to choose from, is not left. A doubt is kept:
  // the scan then leaves the currency empty or gives both to choose from, and the person chooses by the picture.
  const currencyChoices = choicesOf(document.currency, compact, (option) => /^[A-Z]{3}$/.test(option));
  const dualDisplay = (currency === EURO || currency === LEV) && new Set(currencyChoices.map((choice) => choice.value)).size < 2 && isDualDisplayNote(document.currency.note);
  take('currency', dualDisplay ? { ...document.currency, note: null } : document.currency, currency, currencyRead, null, currencyChoices);
  const isNote = kind === 'credit_note' || kind === 'debit_note';

  const read: ExpenseFields = {
    // A kind and a currency the scan did not read stay empty: the rule flags them until a person chooses.
    kind,
    supplierName: text('supplierName', supplier.name),
    supplierEik: text('supplierEik', supplier.eik, compact),
    supplierVatNumber: text('supplierVatNumber', supplier.vatNumber, compact),
    supplierCountry,
    supplierIban: text('supplierIban', supplier.iban, compact),
    supplierStreet: text('supplierStreet', supplier.street),
    supplierStreetNumber: text('supplierStreetNumber', supplier.streetNumber),
    supplierCity: text('supplierCity', supplier.city),
    supplierPostalCode: text('supplierPostalCode', supplier.postalCode),
    supplierRegion: text('supplierRegion', supplier.region),
    // The recipient as printed, also when it is not the company: the rule compares it, and a person corrects it.
    recipientName: text('recipientName', document.recipient.name),
    recipientEik: text('recipientEik', document.recipient.eik, compact),
    recipientVatNumber: text('recipientVatNumber', document.recipient.vatNumber, compact),
    number: text('number', document.number),
    issueDate: date('issueDate', document.issueDate),
    taxEventDate: date('taxEventDate', document.taxEventDate),
    // The day it was received is the day of the upload, not something the scan reads.
    receivedDate: snapshot.fields.receivedDate,
    dueDate: date('dueDate', document.dueDate),
    description: text('description', document.description),
    correctedNumber: isNote ? text('correctedNumber', document.correctedInvoice.number) : null,
    correctedIssueDate: isNote ? date('correctedIssueDate', document.correctedInvoice.issueDate) : null,
    currency,
    lines,
    grossCents: cents('gross', document.grossCents),
  };
  // The scan is told to leave an ЕИК that is not printed empty; of a Bulgarian company it is in its VAT number.
  const fields = withEikOfVatNumber(read, fieldSources);

  if (document.notInvoice !== null) general.unshift(notInvoiceNote(document.notInvoice));
  const whole = blank(document.note);
  if (whole !== null) general.push({ field: null, severity: 'warning', text: whole });

  const pages = [...new Set(document.pages.filter((page) => given.includes(page)))].sort((a, b) => a - b);
  return {
    pages: pages.length === 0 ? [...given] : pages,
    fields,
    scanNotes: [...general, ...scanNotes],
    fieldSources,
    supplierAddress: blank(supplier.address.value),
  };
}

// The documents of the result of a scan in the order of their expenses: first the one of the expense that was scanned,
// then the ones no expense has yet. The expense takes the document on the pages it had (the most of them); at its
// first scan, the first document. A document on the pages of another expense of the file is that expense's, and is
// left to it. A document on none of the pages the scan was given is not of this scan (when every one is such, the scan
// named no page well, and its documents are taken as they come).
function scannedDocuments(input: ScanResultInput): ScannedDocument[] {
  const { ownPages, takenPages } = input;
  const given = givenPages(input);
  const seen = input.documents.filter((document) => document.pages.some((page) => given.includes(page)));
  const documents = seen.length === 0 ? input.documents : seen;
  const free = documents.filter((document) => !document.pages.some((page) => takenPages.includes(page)));
  const shared = (document: ScannedDocument): number => (ownPages === null ? 0 : document.pages.filter((page) => ownPages.includes(page)).length);
  const most = Math.max(0, ...documents.map(shared));
  const own = (most === 0 ? undefined : documents.find((document) => shared(document) === most)) ?? free[0] ?? documents[0];
  return own === undefined ? [] : [own, ...free.filter((document) => document !== own)];
}

/**
 * The expenses of the result of a scan: the first is the expense that was scanned, the rest are new ones, one for each
 * other document of the file.
 */
export function scannedExpenses(snapshot: ExpenseSnapshot, input: ScanResultInput): ScannedExpense[] {
  return scannedDocuments(input).map((document) => expenseOf(snapshot, document, givenPages(input)));
}

const KIND_NAMES: Readonly<Record<ExpenseKind, string>> = { invoice: 'Фактура', credit_note: 'Кредитно известие', debit_note: 'Дебитно известие' };
const DATE_FIELDS: readonly string[] = ['issueDate', 'taxEventDate', 'dueDate', 'correctedIssueDate'];

// What a scan again of an expense that was confirmed at some time read otherwise than the expense holds: for each such field a warning with
// the two values to choose from, and what the scan read of it now, kept next to the field. Nothing of the expense is
// replaced. The day it was received is not read by a scan. Lines by rate of other rates than the ones the expense has
// are said as a whole: there is no one value to choose.
function differencesOf(snapshot: ExpenseSnapshot, read: ScannedExpense): Pick<ExpenseCompared, 'scanNotes' | 'fieldSources'> {
  const now = snapshot.fields;
  const scanNotes: ScanNote[] = [];
  const fieldSources: Record<string, FieldSource> = { ...snapshot.fieldSources };

  // `before` and `after` are the values as the form holds them; `show` gives one as a person reads it.
  const differ = (field: string, before: string | null, after: string | null, show: (value: string, side: ExpenseFields) => string, readField = field): void => {
    if (before === after) return;
    const source = read.fieldSources[readField];
    if (source !== undefined) fieldSources[field] = { ...fieldSources[field], ...source };
    const old = before === null ? null : show(before, now);
    const fresh = after === null ? null : show(after, read.fields);
    if (fresh === null) {
      scanNotes.push({ field, severity: 'warning', text: `Новото сканиране не прочете това поле, а в разхода е „${old ?? ''}“. Провери го по снимката.` });
    } else if (old === null || before === null) {
      scanNotes.push({ field, severity: 'warning', text: `Новото сканиране прочете „${fresh}“, а в разхода полето е празно. Избери стойността или остави полето празно.`, options: [fresh], values: [after ?? ''] });
    } else {
      scanNotes.push({ field, severity: 'warning', text: `Новото сканиране прочете „${fresh}“, а в разхода е „${old}“. Избери едната.`, options: [old, fresh], values: [before, after ?? ''] });
    }
  };
  const asIs = (value: string): string => value;
  const asMoney = (value: string, side: ExpenseFields): string => money(Number(value), side.currency);
  const cents = (value: number | null): string | null => (value === null ? null : String(value));

  for (const field of EXPENSE_TEXT_FIELDS) {
    // The day it was received is not read by a scan. The address goes only to a new counterparty, and an expense that
    // was confirmed has its counterparty: its address is the counterparty's, and a scan says nothing of it.
    if (field === 'receivedDate' || ADDRESS.includes(field)) continue;
    differ(field, clean(now[field]), read.fields[field], DATE_FIELDS.includes(field) ? bgDate : asIs);
  }
  differ('kind', now.kind, read.fields.kind, (value) => KIND_NAMES[value as ExpenseKind]);
  differ('currency', now.currency, read.fields.currency, asIs);
  differ('gross', cents(now.grossCents), cents(read.fields.grossCents), asMoney);

  const sameRates = now.lines.length === read.fields.lines.length && now.lines.every((line) => read.fields.lines.some((other) => other.treatmentId === line.treatmentId));
  if (sameRates) {
    now.lines.forEach((line, place) => {
      const at = read.fields.lines.findIndex((other) => other.treatmentId === line.treatmentId);
      const other = read.fields.lines[at];
      differ(lineField(place, 'net'), cents(line.netCents), cents(other?.netCents ?? null), asMoney, lineField(at, 'net'));
      differ(lineField(place, 'vat'), cents(line.vatCents), cents(other?.vatCents ?? null), asMoney, lineField(at, 'vat'));
    });
  } else {
    const title = (id: string): string => snapshot.treatments.find((treatment) => treatment.id === id)?.title ?? '';
    const lines = read.fields.lines.map((line) => `${title(line.treatmentId)}: основа ${line.netCents === null ? 'не се чете' : money(line.netCents, read.fields.currency)}, ДДС ${line.vatCents === null ? 'не се чете' : money(line.vatCents, read.fields.currency)}`);
    scanNotes.push({
      field: 'lines',
      severity: 'warning',
      text: `Новото сканиране прочете други редове по ставка${lines.length === 0 ? ': нито един' : ` (${lines.join('; ')})`}. Редовете на разхода не са сменени: сравни ги със снимката.`,
    });
  }
  return { scanNotes, fieldSources };
}
