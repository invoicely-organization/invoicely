// INV-83 "Фирмата тръгва от датата на старт: периоди и сметкоплан": the rules of "Дата на старт" and "Регистрирана на"
// that the form of the web and the api share (the table of "Какво правим"; К1, К8, К9, К10), with the texts of the
// screen exactly as the task writes them.
import { describe, expect, test } from 'vitest';
import { checkStartDate, defaultStartDate, EARLIEST_START_DATE, latestStartDate, START_DATE_ISSUES } from './company-start.ts';

const TODAY = '2026-11-30'; // "днес е 30.11.2026"

describe('defaultStartDate', () => {
  test('К1: on 01.12.2026 in Bulgaria the start date offered is 01.12.2026; on 30.11.2026 it is 01.11.2026', () => {
    expect(defaultStartDate('2026-12-01')).toBe('2026-12-01'); // К1
    expect(defaultStartDate(TODAY)).toBe('2026-11-01'); // S-07 step 1; ADR-005 §1 "формата предлага 01.11.2026"
  });
});

describe('latestStartDate', () => {
  test('К9: the latest start date is the last day of the next month', () => {
    expect(latestStartDate(TODAY)).toBe('2026-12-31'); // К9: on 30.11.2026, 01.01.2027 is too late
    expect(latestStartDate('2026-12-01')).toBe('2027-01-31'); // over the end of the year
    expect(latestStartDate('2027-01-15')).toBe('2027-02-28'); // February
    expect(latestStartDate('2028-01-31')).toBe('2028-02-29'); // February of a leap year
    expect(latestStartDate('2026-03-31')).toBe('2026-04-30'); // a month of 30 days
  });
});

describe('checkStartDate', () => {
  test('К9: the limits are 01.01.2026 and the end of the next month, both allowed', () => {
    expect(EARLIEST_START_DATE).toBe('2026-01-01'); // the table: "най-рано 01.01.2026"
    expect(checkStartDate({ startDate: '2026-01-01', today: TODAY })).toEqual([]);
    expect(checkStartDate({ startDate: '2025-12-31', today: TODAY })).toEqual(['START_DATE_TOO_EARLY']);
    expect(checkStartDate({ startDate: '2026-12-31', today: TODAY })).toEqual([]);
    expect(checkStartDate({ startDate: '2027-01-01', today: TODAY })).toEqual(['START_DATE_TOO_LATE']);
  });

  test('К9: a date that does not exist is only "Невалидна дата", also for "Регистрирана на"', () => {
    expect(checkStartDate({ startDate: '2026-11-31', today: TODAY })).toEqual(['INVALID_DATE']);
    expect(checkStartDate({ startDate: '2026-09-01', today: TODAY, registeredOn: '2026-02-30' })).toEqual(['INVALID_DATE']);
    expect(checkStartDate({ startDate: '01.09.2026', today: TODAY })).toEqual(['INVALID_DATE']);
  });

  test('К10: "Регистрирана на" may be the start date or before it, not after', () => {
    expect(checkStartDate({ startDate: '2026-09-01', today: TODAY, registeredOn: '2026-09-01' })).toEqual([]);
    expect(checkStartDate({ startDate: '2026-09-01', today: TODAY, registeredOn: '2026-09-02' })).toEqual(['REGISTERED_AFTER_START']);
    expect(checkStartDate({ startDate: '2026-09-01', today: TODAY, registeredOn: null })).toEqual([]);
  });

  test('К8: a company with records has only one answer, whatever the date', () => {
    expect(checkStartDate({ startDate: '2025-01-01', today: TODAY, hasRecords: true })).toEqual(['START_DATE_LOCKED']);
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
