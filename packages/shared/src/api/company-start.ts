import { localDateSchema } from './primitives.ts';

// The rules of "Дата на старт" and "Регистрирана на" of a company (INV-83, the table of "Какво правим"; ADR-005 §1).
// One implementation for the form of the web and the check of the api, so the two never differ. Dates are text
// 'YYYY-MM-DD'.

// Before 01.01.2026 the books are in leva: they come in as history and opening balances (ADR-008), not as months.
export const EARLIEST_START_DATE = '2026-01-01';

// What is wrong with a start date, with the field it is shown under and its text on the screen (INV-83 К8, К9, К10).
export const START_DATE_ISSUES = {
  INVALID_DATE: { field: 'startDate', message: 'Невалидна дата' },
  START_DATE_TOO_EARLY: { field: 'startDate', message: 'Датата на старт може да е най-рано 01.01.2026' },
  START_DATE_TOO_LATE: { field: 'startDate', message: 'Датата на старт може да е най-късно до края на следващия месец' },
  REGISTERED_AFTER_START: { field: 'registeredOn', message: 'Не може да е след датата на старт' },
  START_DATE_LOCKED: { field: 'startDate', message: 'Фирмата има записи. Датата на старт е заключена.' },
} as const;
export type StartDateIssue = keyof typeof START_DATE_ISSUES;

function isLocalDate(value: string): boolean {
  return localDateSchema.safeParse(value).success;
}

// The start date a new company is offered: the 1st of the current month (ADR-005 §1). `today` is the day in Bulgaria.
export function defaultStartDate(today: string): string {
  return `${today.slice(0, 7)}-01`;
}

// The latest start date allowed on `today`: the last day of the next month (30.11.2026 gives 31.12.2026).
export function latestStartDate(today: string): string {
  const index = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)); // the month after today's, counted from 0
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = month === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(days)}`;
}

export interface StartDateInput {
  readonly startDate: string;
  // The day in Bulgaria.
  readonly today: string;
  readonly registeredOn?: string | null;
  // The company has a document, a journal entry or a settlement; asked only when the start date changes.
  readonly hasRecords?: boolean;
}

// What stops a start date from being saved; [] when it can be saved. A locked start date is the only answer of a
// company with records; a date that is not a date is not checked further.
export function checkStartDate(input: StartDateInput): StartDateIssue[] {
  if (input.hasRecords === true) return ['START_DATE_LOCKED'];
  const registeredOn = input.registeredOn ?? null;
  if (!isLocalDate(input.startDate) || (registeredOn !== null && !isLocalDate(registeredOn))) return ['INVALID_DATE'];
  const issues: StartDateIssue[] = [];
  if (input.startDate < EARLIEST_START_DATE) issues.push('START_DATE_TOO_EARLY');
  if (input.startDate > latestStartDate(input.today)) issues.push('START_DATE_TOO_LATE');
  if (registeredOn !== null && registeredOn > input.startDate) issues.push('REGISTERED_AFTER_START');
  return issues;
}
