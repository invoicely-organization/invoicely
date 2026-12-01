// INV-88 К20, the pure part: why a legal deadline is on another day than the one of its rule. "Когато срок е преместен
// заради неработен ден, тогава на реда му пише защо: при „ДДС за 10.2026“ с дата 16.11.2026 пише „14.11 е събота“; при
// „обр. 1 и обр. 6 за 09.2026“ с дата 26.10.2026 пише „25.10 е неделя“; при официален празник пише датата и „е почивен
// ден“." The rules and the non-working days are those of INV-81 (packages/db/reference); a deadline on a non-working day
// moves to the next working day (ДОПК чл. 22, ал. 7). The weekdays: 14.11.2026 is a Saturday, 25.10.2026 a Sunday,
// 14.12.2026 a Monday; 25.12.2026 is an official holiday (holidays.json, КТ чл. 154).
import { describe, expect, test } from 'vitest';
import { type DeadlineRuleVersion, deadlineShift, dueDate } from './index.js';

interface TestFs {
  readFileSync(path: string, encoding: 'utf8'): string;
}
declare const process: { getBuiltinModule(id: 'node:fs'): TestFs };
const fs = process.getBuiltinModule('node:fs');

const HERE = decodeURIComponent(import.meta.url.replace(/^file:\/\//, '').replace(/[^/]*$/, ''));
const REFERENCE_DIR = HERE.replace(/packages\/domain\/src\/calendar\/$/, 'packages/db/reference/');

interface RuleRow {
  id: string;
  code: string;
  formula: unknown;
  valid_from: string;
  valid_to: string | null;
}
interface HolidayRow {
  date: string;
  superseded_by_id: string | null;
}

const RULES: DeadlineRuleVersion[] = (
  JSON.parse(fs.readFileSync(`${REFERENCE_DIR}deadline_rules.json`, 'utf8')) as RuleRow[]
).map((r) => ({ id: r.id, code: r.code, formula: r.formula, validFrom: r.valid_from, validTo: r.valid_to }));
const HOLIDAYS: string[] = (JSON.parse(fs.readFileSync(`${REFERENCE_DIR}holidays.json`, 'utf8')) as HolidayRow[])
  .filter((h) => h.superseded_by_id === null)
  .map((h) => h.date);

function rule(code: string): DeadlineRuleVersion {
  const r = RULES.find((x) => x.code === code);
  if (r === undefined) throw new Error(`no rule ${code} in deadline_rules.json`);
  return r;
}

describe('К20: the day of the rule and why the deadline moved', () => {
  test('К20: ДДС за 10.2026 is on 16.11.2026 because 14.11 is a Saturday', () => {
    expect(dueDate(rule('vat_return'), '2026-10', HOLIDAYS)).toBe('2026-11-16');
    expect(deadlineShift(rule('vat_return'), '2026-10', HOLIDAYS)).toEqual({ from: '2026-11-14', reason: 'saturday' });
  });

  test('К20: обр. 1 и обр. 6 за 09.2026 is on 26.10.2026 because 25.10 is a Sunday', () => {
    expect(dueDate(rule('nra_forms_1_6'), '2026-09', HOLIDAYS)).toBe('2026-10-26');
    expect(deadlineShift(rule('nra_forms_1_6'), '2026-09', HOLIDAYS)).toEqual({ from: '2026-10-25', reason: 'sunday' });
  });

  test('К20: обр. 1 и обр. 6 за 11.2026 moves off 25.12.2026, an official holiday', () => {
    expect(deadlineShift(rule('nra_forms_1_6'), '2026-11', HOLIDAYS)).toEqual({ from: '2026-12-25', reason: 'holiday' });
  });

  test('К20: a deadline on a working day did not move: ДДС за 11.2026 on Monday 14.12.2026', () => {
    expect(deadlineShift(rule('vat_return'), '2026-11', HOLIDAYS)).toBeNull();
  });

  test('К20: a reminder that never moves (ГДД, shift "none") has no reason, even on a weekend', () => {
    // 30.06.2029 is a Saturday; ГДД stays on it (ЗКПО чл. 92, ал. 1; Етапите на v1, M1: "само напомняне, не се мести").
    expect(deadlineShift(rule('cit_annual_return'), '2028-12', HOLIDAYS)).toBeNull();
  });
});
