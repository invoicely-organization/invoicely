import { describe, expect, test } from 'vitest';
import { checkStartDate } from './company-start.ts';

describe('the start date of a company (Йоан, 18.12.2026: „може да е и 2012-та, няма значение“)', () => {
  test('any past date is a start date: 01.03.2012 and 31.12.2025 are saved', () => {
    expect(checkStartDate({ startDate: '2012-03-01', today: '2026-12-18' })).toEqual([]);
    expect(checkStartDate({ startDate: '2025-12-31', today: '2026-12-18' })).toEqual([]);
  });

  test('the other limits stay: not after the end of the next month, not before "Регистрирана на", locked with records', () => {
    expect(checkStartDate({ startDate: '2027-01-31', today: '2026-12-18' })).toEqual([]);
    expect(checkStartDate({ startDate: '2027-02-01', today: '2026-12-18' })).toEqual(['START_DATE_TOO_LATE']);
    expect(checkStartDate({ startDate: '2012-03-01', registeredOn: '2012-05-10', today: '2026-12-18' })).toEqual(['REGISTERED_AFTER_START']);
    expect(checkStartDate({ startDate: '2012-03-01', today: '2026-12-18', hasRecords: true })).toEqual(['START_DATE_LOCKED']);
  });
});
