// INV-83 К2: a month in a table is "09.2026" (ADR-001 §7: "Период | "2026-10" | ...; в таблица 10.2026").
import { expect, test } from 'vitest';
import { formatPeriod } from './index';

test('К2: formatPeriod shows "2026-09" as "09.2026" and leaves a text that is not a period as it is', () => {
  expect(formatPeriod('2026-09')).toBe('09.2026');
  expect(formatPeriod('2027-01')).toBe('01.2027');
  expect(formatPeriod('2026-13')).toBe('2026-13');
  expect(formatPeriod('')).toBe('');
});
