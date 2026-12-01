// INV-83 "Фирмата тръгва от датата на старт: периоди и сметкоплан": the rules of the start date, the months and the
// first fiscal year as pure functions of @invoicely/domain/calendar (ADR-002 §2: dates and deadlines are domain rules,
// without database or network). The e2e tests of the same criteria are in e2e/scenarios/inv83-start.spec.ts.
//
// Contract assumed (the task gives the behaviour, not these names; the test author decided them, see the PR):
// - packages/domain/src/calendar/index.ts exports
//     companyPeriods(startDate: LocalDate, today: LocalDate): YearMonth[]
//       the months that get a row in `periods` (one per kind), from the month of the start date to the month after
//       today's month, in order ("Какво правим"; ADR-005 §1: "от start_date до следващия месец");
//     firstFiscalYear(startDate: LocalDate, registeredOn: LocalDate | null): { year: number; startDate: LocalDate; endDate: LocalDate }
//       the fiscal year of the start date; it starts on "Регистрирана на" when that is in the year of the start, else
//       on 01.01 (ADR-003 §3, ADR-005 §1);
//   The limits of a start date (К8, К9, К10: checkStartDate) are one rule for the api and the web, so they are in
//   packages/shared (src/api/company-start.ts), with their tests in company-start.test.ts there.
// - Dates are text 'YYYY-MM-DD' (LocalDate), months 'YYYY-MM' (YearMonth), as the rest of calendar.
import { describe, expect, test } from 'vitest';
import { companyPeriods, firstFiscalYear, sofiaDate } from './index.js';

// "днес" of the task's examples: 30.11.2026 (Sofia).
const TODAY = '2026-11-30';

describe('companyPeriods', () => {
  test('К2: start 01.09.2026, today 30.11.2026 gives 09.2026, 10.2026, 11.2026 and 12.2026', () => {
    expect(companyPeriods('2026-09-01', TODAY)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']); // К2, table "Какво се създава"
  });

  test('К4: start 15.03.2026 makes 03.2026 the first month, up to 12.2026', () => {
    expect(companyPeriods('2026-03-15', TODAY)).toEqual([
      '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
    ]); // К4: "първият месец е 03.2026"; "до месеца след текущия"
  });

  test('К7: start moved to 01.07.2026 gives 07.2026 to 12.2026; moved to 01.10.2026 gives 10.2026 to 12.2026 (no 09.2026)', () => {
    expect(companyPeriods('2026-07-01', TODAY)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']); // К7; ADR-005 §1 example "от 2026-07 до 2026-12"
    expect(companyPeriods('2026-10-01', TODAY)).toEqual(['2026-10', '2026-11', '2026-12']); // К7: "месецът 09.2026 изчезва"
  });

  test('К1: on 01.12.2026 (Sofia) the default start 01.12.2026 gives 12.2026 and 01.2027', () => {
    expect(companyPeriods('2026-12-01', '2026-12-01')).toEqual(['2026-12', '2027-01']); // К1 date; "до месеца след текущия"
  });
});

// Added to the tests of the task: "днес" of the api is the day in Bulgaria of the moment of its clock (ADR-001 §6).
describe('sofiaDate', () => {
  test('К1: 30.11.2026, 22:30 UTC is 01.12.2026 in Bulgaria; 21:59 UTC is still 30.11.2026', () => {
    expect(sofiaDate(new Date('2026-11-30T22:30:00.000Z'))).toBe('2026-12-01'); // К1: "30.11.2026, 22:30 UTC"
    expect(sofiaDate(new Date('2026-11-30T21:59:00.000Z'))).toBe('2026-11-30'); // EET, UTC+2
  });

  test('К1: in summer time (EEST, UTC+3) the day turns at 21:00 UTC', () => {
    expect(sofiaDate(new Date('2026-06-30T21:00:00.000Z'))).toBe('2026-07-01');
    expect(sofiaDate(new Date('2026-06-30T20:59:00.000Z'))).toBe('2026-06-30');
  });
});

describe('firstFiscalYear', () => {
  test('К3: without "Регистрирана на" and start 01.09.2026 the year is 2026, 01.01.2026 to 31.12.2026', () => {
    expect(firstFiscalYear('2026-09-01', null)).toEqual({ year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' }); // К3
  });

  test('К4: "Регистрирана на" 15.03.2026 and start 15.03.2026 give the year from 15.03.2026 to 31.12.2026', () => {
    expect(firstFiscalYear('2026-03-15', '2026-03-15')).toEqual({ year: 2026, startDate: '2026-03-15', endDate: '2026-12-31' }); // К4
  });

  test('К4: "Регистрирана на" 10.05.2025 and start 01.09.2026 give the year from 01.01.2026', () => {
    expect(firstFiscalYear('2026-09-01', '2025-05-10')).toEqual({ year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' }); // К4
  });

  test('К4: ADR-005 §1 example: registered and started on 15.09.2026, the year 2026 is from 15.09.2026 to 31.12.2026', () => {
    expect(firstFiscalYear('2026-09-15', '2026-09-15')).toEqual({ year: 2026, startDate: '2026-09-15', endDate: '2026-12-31' }); // ADR-005 §1, ADR-003 §3
  });
});
