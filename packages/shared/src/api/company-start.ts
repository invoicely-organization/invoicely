import { z } from 'zod';
import { localDateSchema } from './primitives.ts';

// The rules of "Дата на старт" and "Регистрирана на" of a company (INV-83, the table of "Какво правим"; ADR-005 §1).
// One implementation for the check of the api (`checkStartDate`) and the form of the web (`companyStartSchema`), so
// the two never differ. Dates are text 'YYYY-MM-DD'; `today` is the day in Bulgaria.

// Before 01.01.2026 the books are in leva: they come in as history and opening balances (ADR-008), not as months.
export const EARLIEST_START_DATE = '2026-01-01';

// What stops a start date from being saved, with the field it is shown under and its text on the screen (INV-83 К8,
// К9, К10).
export const START_DATE_ISSUES = {
  INVALID_DATE: { field: 'startDate', message: 'Невалидна дата' },
  REGISTERED_ON_INVALID: { field: 'registeredOn', message: 'Невалидна дата' },
  START_DATE_TOO_EARLY: { field: 'startDate', message: 'Датата на старт може да е най-рано 01.01.2026' },
  START_DATE_TOO_LATE: { field: 'startDate', message: 'Датата на старт може да е най-късно до края на следващия месец' },
  REGISTERED_AFTER_START: { field: 'registeredOn', message: 'Не може да е след датата на старт' },
  START_DATE_LOCKED: { field: 'startDate', message: 'Фирмата има записи. Датата на старт е заключена.' },
} as const;
export type StartDateIssue = keyof typeof START_DATE_ISSUES;

function isLocalDate(value: string): boolean {
  return localDateSchema.safeParse(value).success;
}

// The first day after the latest start date allowed on `today`: the 1st of the month after the next one. On 30.11.2026
// it is 01.01.2027, so 31.12.2026, the end of the next month, is the latest start date.
function dayAfterLatestStart(today: string): string {
  const index = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) + 1; // the month after the next, from 0
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}-01`;
}

export interface StartDateInput {
  readonly startDate: string;
  readonly today: string;
  readonly registeredOn?: string | null;
  // The company has a document, a journal entry or a settlement; asked only when the start date changes.
  readonly hasRecords?: boolean;
}

// What stops a start date from being saved; [] when it can be saved. A locked start date is the only answer of a
// company with records; a text that is not a date is not checked further.
export function checkStartDate(input: StartDateInput): StartDateIssue[] {
  if (input.hasRecords === true) return ['START_DATE_LOCKED'];
  const registeredOn = input.registeredOn ?? null;
  const invalid: StartDateIssue[] = [];
  if (!isLocalDate(input.startDate)) invalid.push('INVALID_DATE');
  if (registeredOn !== null && !isLocalDate(registeredOn)) invalid.push('REGISTERED_ON_INVALID');
  if (invalid.length > 0) return invalid;
  const issues: StartDateIssue[] = [];
  if (input.startDate < EARLIEST_START_DATE) issues.push('START_DATE_TOO_EARLY');
  if (input.startDate >= dayAfterLatestStart(input.today)) issues.push('START_DATE_TOO_LATE');
  if (registeredOn !== null && registeredOn > input.startDate) issues.push('REGISTERED_AFTER_START');
  return issues;
}

// The same rules as a schema, for the form of the web (ADR-001 §2: the web takes schemas from packages/shared, not
// functions): `{ startDate, registeredOn }` on `today`; every issue is on its field, with the text of the screen and its
// code in `params.issue`.
export function companyStartSchema(today: string) {
  return z.object({ startDate: z.string(), registeredOn: z.string().nullable() }).superRefine((value, ctx) => {
    for (const issue of checkStartDate({ ...value, today })) {
      const { field, message } = START_DATE_ISSUES[issue];
      ctx.addIssue({ code: 'custom', path: [field], message, params: { issue } });
    }
  });
}
