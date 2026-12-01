// calendar (domain area 2, ADR-002 §2): dates as text, months, working days and the legal deadlines by rule. Pure: no
// database and no network; the rule and the non-working days come in as arguments. Dates are text 'YYYY-MM-DD' and
// months text 'YYYY-MM', never a JavaScript Date, so the time zone of the process changes nothing (ADR-002 §11).

import type { DeadlineShiftReason } from '@invoicely/shared';

// A calendar date as text, 'YYYY-MM-DD'.
export type LocalDate = string;
// A month as text, 'YYYY-MM'.
export type YearMonth = string;

interface Ymd {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const MONTH_RE = /^(\d{4})-(\d{2})$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

// The days of a month: 28 to 31.
export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

function formatDate(d: Ymd): LocalDate {
  return `${pad(d.year, 4)}-${pad(d.month, 2)}-${pad(d.day, 2)}`;
}

// 'YYYY-MM' with a month 01..12; anything else is an error (INV-81 К15: "невалиден месец дава грешка, не дата").
export function parseYearMonth(value: string): { readonly year: number; readonly month: number } {
  const m = MONTH_RE.exec(value);
  const year = Number(m?.[1]);
  const month = Number(m?.[2]);
  if (m === null || month < 1 || month > 12) throw new RangeError(`calendar: "${value}" is not a month YYYY-MM`);
  return { year, month };
}

// 'YYYY-MM-DD' that is a real day of the calendar; anything else is an error.
export function parseLocalDate(value: string): Ymd {
  const m = DATE_RE.exec(value);
  const year = Number(m?.[1]);
  const month = Number(m?.[2]);
  const day = Number(m?.[3]);
  if (m === null || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new RangeError(`calendar: "${value}" is not a date YYYY-MM-DD`);
  }
  return { year, month, day };
}

// 0 = Sunday .. 6 = Saturday, by Sakamoto's method on the proleptic Gregorian calendar (integer arithmetic only).
function dayOfWeek(d: Ymd): number {
  const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  const y = d.month < 3 ? d.year - 1 : d.year;
  const offset = t[d.month - 1] ?? 0;
  return (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + offset + d.day) % 7;
}

function nextDay(d: Ymd): Ymd {
  if (d.day < daysInMonth(d.year, d.month)) return { ...d, day: d.day + 1 };
  if (d.month < 12) return { year: d.year, month: d.month + 1, day: 1 };
  return { year: d.year + 1, month: 1, day: 1 };
}

// A working day is not a Saturday, not a Sunday and not in `holidays` (the official non-working days, КТ чл. 154).
export function isWorkingDay(date: LocalDate, holidays: Iterable<LocalDate>): boolean {
  const d = parseLocalDate(date);
  const dow = dayOfWeek(d);
  return dow !== 0 && dow !== 6 && !new Set(holidays).has(formatDate(d));
}

// The date itself when it is a working day, else the first working day after it (ДОПК чл. 22, ал. 7).
export function nextWorkingDay(date: LocalDate, holidays: Iterable<LocalDate>): LocalDate {
  const off = new Set(holidays);
  let d = parseLocalDate(date);
  for (;;) {
    const dow = dayOfWeek(d);
    if (dow !== 0 && dow !== 6 && !off.has(formatDate(d))) return formatDate(d);
    d = nextDay(d);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The legal deadline by rule (ADR-006 §1, ADR-003 §4: deadline_rules.formula).

// How often the obligation comes: every month; every quarter (the period is the last month of one of `quarters`);
// every year (the period is December of the year).
export const DEADLINE_FREQUENCIES = ['monthly', 'quarterly', 'yearly'] as const;
export type DeadlineFrequency = (typeof DEADLINE_FREQUENCIES)[number];

// Whether a deadline on a non-working day moves to the next working day (ДОПК чл. 22, ал. 7) or stays.
export const DEADLINE_SHIFTS = ['next_working_day', 'none'] as const;
export type DeadlineShift = (typeof DEADLINE_SHIFTS)[number];

// The formula of a rule: the deadline is `day` of the month `months_after` months after the period; a day past the end
// of that month is its last day. Example: ДДС {monthly, months_after 1, day 14, next_working_day}.
export interface DeadlineFormula {
  readonly frequency: DeadlineFrequency;
  readonly quarters?: readonly number[];
  readonly months_after: number;
  readonly day: number;
  readonly shift: DeadlineShift;
}

// A row of deadline_rules as the database or packages/db/reference/deadline_rules.json gives it. `formula` is jsonb,
// so its shape is checked here, at run time.
export interface DeadlineRuleInput {
  readonly code: string;
  readonly formula?: unknown;
}

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}

function isIntIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

export function parseDeadlineFormula(code: string, formula: unknown): DeadlineFormula {
  const bad = (why: string): never => {
    throw new TypeError(`calendar: the formula of the deadline rule ${code} ${why}`);
  };
  if (typeof formula !== 'object' || formula === null || Array.isArray(formula)) return bad('is not an object');
  const f: Record<string, unknown> = { ...formula };
  const { frequency, quarters, months_after: monthsAfter, day, shift } = f;
  if (!isOneOf(DEADLINE_FREQUENCIES, frequency)) return bad(`has no frequency of ${DEADLINE_FREQUENCIES.join(', ')}`);
  if (!isOneOf(DEADLINE_SHIFTS, shift)) return bad(`has no shift of ${DEADLINE_SHIFTS.join(', ')}`);
  if (!isIntIn(monthsAfter, 0, 24)) return bad('has no months_after from 0 to 24');
  if (!isIntIn(day, 1, 31)) return bad('has no day from 1 to 31');
  if (quarters === undefined) return { frequency, months_after: monthsAfter, day, shift };
  if (frequency !== 'quarterly' || !Array.isArray(quarters) || !quarters.every((q) => isIntIn(q, 1, 4))) {
    return bad('has quarters that are not quarters 1 to 4 of a quarterly rule');
  }
  const qs: number[] = quarters.filter((q): q is number => isIntIn(q, 1, 4));
  return { frequency, quarters: qs, months_after: monthsAfter, day, shift };
}

// The day of the rule for the obligation of `period`, before a move off a non-working day: `day` of the month
// `months_after` months after the period, the last day of that month when it has no such day.
// period: the month of the obligation, 'YYYY-MM'. For a yearly rule it is December of the year ('2026-12' is ГФО for
// 2026); for a quarterly one the last month of the quarter ('2028-03' is Q1 2028); for Приложение 9 the month the sick
// leave was presented. An invalid month, a period that does not fit the frequency or a bad formula is an error.
function ruleDate(rule: DeadlineRuleInput, period: YearMonth): { readonly date: LocalDate; readonly formula: DeadlineFormula } {
  const formula = parseDeadlineFormula(rule.code, rule.formula);
  const { year, month } = parseYearMonth(period);
  if (formula.frequency === 'yearly' && month !== 12) {
    throw new RangeError(`calendar: ${rule.code} is yearly; its period is December of the year, not ${period}`);
  }
  if (formula.frequency === 'quarterly') {
    const quarter = month / 3;
    if (!Number.isInteger(quarter) || (formula.quarters !== undefined && !formula.quarters.includes(quarter))) {
      throw new RangeError(`calendar: ${rule.code} has no deadline for the period ${period}`);
    }
  }
  const monthIndex = year * 12 + (month - 1) + formula.months_after;
  const dueYear = Math.floor(monthIndex / 12);
  const dueMonth = (monthIndex % 12) + 1;
  return { date: formatDate({ year: dueYear, month: dueMonth, day: Math.min(formula.day, daysInMonth(dueYear, dueMonth)) }), formula };
}

// The due date of `rule` for the obligation of `period`, as text 'YYYY-MM-DD': the day of the rule, moved to the next
// working day when the rule says so (ДОПК чл. 22, ал. 7). holidays: the official non-working days, 'YYYY-MM-DD' (the
// `date` of holidays).
export function dueDate(rule: DeadlineRuleInput, period: YearMonth, holidays: Iterable<LocalDate>): LocalDate {
  const { date, formula } = ruleDate(rule, period);
  return formula.shift === 'next_working_day' ? nextWorkingDay(date, holidays) : date;
}

// INV-88 К20: why the due date of `rule` for `period` is not the day of the rule: that day (`from`) is a Saturday, a
// Sunday or an official non-working day (КТ чл. 154). null when the deadline is on the day of the rule (a working day,
// or a rule that never moves).
export interface DeadlineMove {
  readonly from: LocalDate;
  readonly reason: DeadlineShiftReason;
}

export function deadlineMove(rule: DeadlineRuleInput, period: YearMonth, holidays: Iterable<LocalDate>): DeadlineMove | null {
  const { date, formula } = ruleDate(rule, period);
  if (formula.shift !== 'next_working_day' || nextWorkingDay(date, holidays) === date) return null;
  const dow = dayOfWeek(parseLocalDate(date));
  return { from: date, reason: dow === 6 ? 'saturday' : dow === 0 ? 'sunday' : 'holiday' };
}

// The start of a company (INV-83; ADR-005 §1; ADR-003 §3) ------------------------------------------------------------
// The limits of a start date are not here: they are in packages/shared (checkStartDate), so the form of the web checks
// the same as the api.

// A month as a number that grows by 1 a month (year * 12 + month - 1), and back: for the arithmetic of months.
export function monthIndex(value: YearMonth): number {
  const { year, month } = parseYearMonth(value);
  return year * 12 + month - 1;
}

export function monthOfIndex(index: number): YearMonth {
  return `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1, 2)}`;
}

// The same day `months` months later; the last day of that month when it has no such day (30.11.2026 + 3 is
// 28.02.2027).
export function addMonthsToDate(date: LocalDate, months: number): LocalDate {
  const { year, month, day } = parseLocalDate(date);
  const index = year * 12 + month - 1 + months;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return formatDate({ year: y, month: m, day: Math.min(day, daysInMonth(y, m)) });
}

// The number of the day since 01.03.0000 of the proleptic Gregorian calendar (integer arithmetic only).
function dayNumber(date: LocalDate): number {
  const { year, month, day } = parseLocalDate(date);
  const y = month <= 2 ? year - 1 : year;
  const m = month <= 2 ? month + 9 : month - 3;
  return 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + Math.floor((153 * m + 2) / 5) + day - 1;
}

// The days from `from` to `to`: 0 the same day, 1 the next, -14 fourteen days before.
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return dayNumber(to) - dayNumber(from);
}

// The months that get a row in `periods` (one per kind): from the month of the start date to the month after today's
// month, in order (ADR-005 §1: "от start_date до следващия месец"). Start 01.09.2026 on 30.11.2026 gives 2026-09 to
// 2026-12.
export function companyPeriods(startDate: LocalDate, today: LocalDate): YearMonth[] {
  parseLocalDate(startDate);
  parseLocalDate(today);
  const months: YearMonth[] = [];
  const last = monthIndex(today.slice(0, 7)) + 1;
  for (let i = monthIndex(startDate.slice(0, 7)); i <= last; i += 1) {
    months.push(monthOfIndex(i));
  }
  return months;
}

export interface FiscalYearDates {
  readonly year: number;
  readonly startDate: LocalDate;
  readonly endDate: LocalDate;
}

// The fiscal year of the start date: the calendar year (ADR-003 §3: by the Accountancy Act); it starts on "Регистрирана на" when that is in the year
// of the start, else on 01.01 (ADR-003 §3, ADR-005 §1). Registered and started on 15.09.2026: 15.09.2026 to 31.12.2026.
export function firstFiscalYear(startDate: LocalDate, registeredOn: LocalDate | null): FiscalYearDates {
  const { year } = parseLocalDate(startDate);
  const registeredThisYear = registeredOn !== null && parseLocalDate(registeredOn).year === year;
  return {
    year,
    startDate: registeredThisYear ? registeredOn : `${pad(year, 4)}-01-01`,
    endDate: `${pad(year, 4)}-12-31`,
  };
}

// The day in Bulgaria of a moment, 'YYYY-MM-DD': 30.11.2026, 22:30 UTC is 01.12.2026 (INV-83 К1). The moment comes in
// as an argument (the Clock of the api), so the function stays pure.
export function sofiaDate(at: Date): LocalDate {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
