// INV-83 "Фирмата тръгва от датата на старт: периоди и сметкоплан": the rules of "Дата на старт" and "Регистрирана на"
// that the form of the web and the api share (the table of "Какво правим"; К8, К9, К10), with the texts of the screen
// exactly as the task writes them.
import { describe, expect, test } from 'vitest';
import { checkStartDate, companyStartSchema, EARLIEST_START_DATE, START_DATE_ISSUES } from './company-start.ts';

const TODAY = '2026-11-30'; // "днес е 30.11.2026"

describe('checkStartDate', () => {
  test('К9: the limits are 01.01.2026 and the end of the next month, both allowed', () => {
    expect(EARLIEST_START_DATE).toBe('2026-01-01'); // the table: "най-рано 01.01.2026"
    expect(checkStartDate({ startDate: '2026-01-01', today: TODAY })).toEqual([]);
    expect(checkStartDate({ startDate: '2025-12-31', today: TODAY })).toEqual(['START_DATE_TOO_EARLY']);
    expect(checkStartDate({ startDate: '2026-12-31', today: TODAY })).toEqual([]);
    expect(checkStartDate({ startDate: '2027-01-01', today: TODAY })).toEqual(['START_DATE_TOO_LATE']);
  });

  test('К9: the end of the next month over the end of a year, in February and in a month of 30 days', () => {
    expect(checkStartDate({ startDate: '2027-01-31', today: '2026-12-01' })).toEqual([]);
    expect(checkStartDate({ startDate: '2027-02-01', today: '2026-12-01' })).toEqual(['START_DATE_TOO_LATE']);
    expect(checkStartDate({ startDate: '2027-02-28', today: '2027-01-15' })).toEqual([]);
    expect(checkStartDate({ startDate: '2027-03-01', today: '2027-01-15' })).toEqual(['START_DATE_TOO_LATE']);
    expect(checkStartDate({ startDate: '2028-02-29', today: '2028-01-31' })).toEqual([]); // a leap year
    expect(checkStartDate({ startDate: '2026-04-30', today: '2026-03-31' })).toEqual([]);
    expect(checkStartDate({ startDate: '2026-05-01', today: '2026-03-31' })).toEqual(['START_DATE_TOO_LATE']);
  });

  test('К9: a date that does not exist is only "Невалидна дата", under its own field', () => {
    expect(checkStartDate({ startDate: '2026-11-31', today: TODAY })).toEqual(['INVALID_DATE']);
    expect(checkStartDate({ startDate: '01.09.2026', today: TODAY })).toEqual(['INVALID_DATE']);
    expect(checkStartDate({ startDate: '2026-09-01', today: TODAY, registeredOn: '2026-02-30' })).toEqual(['REGISTERED_ON_INVALID']);
  });

  test('К10: "Регистрирана на" may be the start date or before it, not after', () => {
    expect(checkStartDate({ startDate: '2026-09-01', today: TODAY, registeredOn: '2026-09-01' })).toEqual([]);
    expect(checkStartDate({ startDate: '2026-09-01', today: TODAY, registeredOn: '2026-09-02' })).toEqual(['REGISTERED_AFTER_START']);
    expect(checkStartDate({ startDate: '2026-09-01', today: TODAY, registeredOn: '2026-09-15' })).toEqual(['REGISTERED_AFTER_START']); // S-07 step 3
    expect(checkStartDate({ startDate: '2026-09-01', today: TODAY, registeredOn: null })).toEqual([]); // К2, К3
    expect(checkStartDate({ startDate: '2026-03-15', today: TODAY, registeredOn: '2026-03-15' })).toEqual([]); // К4
    expect(checkStartDate({ startDate: '2026-09-01', today: TODAY, registeredOn: '2025-05-10' })).toEqual([]); // К4
  });

  test('К8: a company with records has only one answer, whatever the date; without records the date is taken (К7)', () => {
    expect(checkStartDate({ startDate: '2025-01-01', today: TODAY, hasRecords: true })).toEqual(['START_DATE_LOCKED']);
    expect(checkStartDate({ startDate: '2026-07-01', today: TODAY, hasRecords: true })).toEqual(['START_DATE_LOCKED']); // К8
    expect(checkStartDate({ startDate: '2026-07-01', today: TODAY, hasRecords: false })).toEqual([]); // К7
  });
});

describe('companyStartSchema', () => {
  test('К9, К10: the issues are on their fields with the texts of the screen; a date in the limits passes', () => {
    const schema = companyStartSchema(TODAY);
    expect(schema.safeParse({ startDate: '2026-09-01', registeredOn: null }).success).toBe(true); // К2, К3
    const issues = (value: { startDate: string; registeredOn: string | null }) =>
      (schema.safeParse(value).error?.issues ?? []).map((i) => ({ path: i.path, message: i.message }));
    expect(issues({ startDate: '2027-01-01', registeredOn: null })).toEqual([
      { path: ['startDate'], message: 'Датата на старт може да е най-късно до края на следващия месец' },
    ]); // К9
    expect(issues({ startDate: '2025-12-01', registeredOn: null })).toEqual([
      { path: ['startDate'], message: 'Датата на старт може да е най-рано 01.01.2026' },
    ]); // К9
    expect(issues({ startDate: '2026-11-31', registeredOn: null })).toEqual([{ path: ['startDate'], message: 'Невалидна дата' }]); // К9
    expect(issues({ startDate: '2026-09-01', registeredOn: '2026-09-15' })).toEqual([
      { path: ['registeredOn'], message: 'Не може да е след датата на старт' },
    ]); // К10
  });
});

describe('START_DATE_ISSUES', () => {
  test('К8, К9, К10: the texts of the screen and the field each is shown under', () => {
    expect(START_DATE_ISSUES.INVALID_DATE).toEqual({ field: 'startDate', message: 'Невалидна дата' }); // К9
    expect(START_DATE_ISSUES.START_DATE_TOO_LATE).toEqual({
      field: 'startDate',
      message: 'Датата на старт може да е най-късно до края на следващия месец',
    }); // К9
    expect(START_DATE_ISSUES.START_DATE_TOO_EARLY).toEqual({
      field: 'startDate',
      message: 'Датата на старт може да е най-рано 01.01.2026',
    }); // К9
    expect(START_DATE_ISSUES.REGISTERED_AFTER_START).toEqual({
      field: 'registeredOn',
      message: 'Не може да е след датата на старт',
    }); // К10
    expect(START_DATE_ISSUES.START_DATE_LOCKED.message).toBe('Фирмата има записи. Датата на старт е заключена.'); // К8
  });
});
