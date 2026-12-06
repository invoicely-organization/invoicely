// INV-83 К2: a month in a table is "09.2026" (ADR-001 §7: "Период | "2026-10" | ...; в таблица 10.2026").
import { expect, test } from 'vitest';
import { formatDayMonth, formatPeriod } from './index';

test('К2: formatPeriod shows "2026-09" as "09.2026" and leaves a text that is not a period as it is', () => {
  expect(formatPeriod('2026-09')).toBe('09.2026');
  expect(formatPeriod('2027-01')).toBe('01.2027');
  expect(formatPeriod('2026-13')).toBe('2026-13');
  expect(formatPeriod('')).toBe('');
});

// INV-88 К19, К20: the day and the month of „Следващите 7 дни“ („днес · пн 30.11“, „14.11 е събота“).
test('INV-88 К19: formatDayMonth shows "2026-11-30" as "30.11" and "2026-12-01" as "01.12"; a text that is not a date stays', () => {
  expect(formatDayMonth('2026-11-30')).toBe('30.11');
  expect(formatDayMonth('2026-12-01')).toBe('01.12');
  expect(formatDayMonth('31.11')).toBe('31.11');
});
