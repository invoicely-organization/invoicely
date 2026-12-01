// INV-86 "Сроковете и задачите на всяка фирма", the pure part: which legal deadlines and reminders a company has, from
// the month of its start date to 3 months ahead of today, with the rules and the non-working days of INV-81
// (packages/db/reference). "В тестовете днес е 30.11.2026, освен ако критерият казва друго."
//
// The law behind the dates (the source of every rule is in deadline_rules.json, `source`):
// - ДДС: ЗДДС чл. 125, ал. 1 and чл. 89, ал. 1: until the 14th of the next month;
// - обр. 1 и обр. 6: КСО чл. 7, ал. 1, Наредба Н-13 чл. 4: until the 25th of the next month;
// - a deadline on a non-working day moves to the next working day: ДОПК чл. 22, ал. 7 (ДДС, обр. 1 и 6);
// - Приложение 9: КСО чл. 40а, т. 1 (the 10th of the month after the sick leave was presented); ГДД: ЗКПО чл. 92,
//   ал. 1 (30.06 of the next year); ГФО: ЗСч чл. 38 (30.09, Етапите на v1, M1); the advance payments: ЗКПО чл. 87, ал. 4
//   (the 15th of the month after the quarter; quarters 1 to 3). These are only reminders (Етапите на v1, M1: "влизат
//   само като напомняне") and never move.
// The weekdays: 14.11.2026 is a Saturday, 25.10.2026 a Sunday, 14.02.2027 a Sunday, 14.03.2027 a Sunday; 25.12.2026,
// 26.12.2026 and 28.12.2026 are official holidays (holidays.json, КТ чл. 154).
import { describe, expect, test } from 'vitest';
import {
  type CompanyDeadlineFacts,
  type DeadlineRuleVersion,
  companyDeadlines,
  companyReminders,
  daysUntil,
  deadlineUrgency,
  deadlineWindowEnd,
} from './index.js';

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

const TODAY = '2026-11-30';

// К1: ДДС регистрация, "Има служители", start 01.09.2026 (the seed "Тестова кантора", Фирма А ЕООД).
const FIRMA_A: CompanyDeadlineFacts = {
  startDate: '2026-09-01',
  vatRegisteredFrom: '2024-03-01',
  vatDeregisteredAt: null,
  hasEmployees: true,
};

function list(company: CompanyDeadlineFacts, today = TODAY) {
  return companyDeadlines({ company, rules: RULES, holidays: HOLIDAYS, today }).map((d) => `${d.ruleCode} ${d.period} ${d.dueDate}`);
}

function ruleId(code: string): string {
  const id = RULES.find((r) => r.code === code)?.id;
  if (id === undefined) throw new Error(`no rule ${code}`);
  return id;
}

describe('К1–К5: the legal deadlines of a company', () => {
  test('К1: start 01.09.2026 with ДДС and employees: ДДС for 09.2026 until 14.10.2026, обр. 1 и обр. 6 for 09.2026 until 26.10.2026, nothing for 08.2026 or earlier', () => {
    const all = list(FIRMA_A);
    expect(all).toContain('vat_return 2026-09 2026-10-14'); // К1 „ДДС за 09.2026, до 14.10.2026“
    expect(all).toContain('nra_forms_1_6 2026-09 2026-10-26'); // К1 „обр. 1 и обр. 6 за 09.2026, до 26.10.2026“
    expect(all.filter((d) => d.split(' ')[1] !== undefined && (d.split(' ')[1] ?? '') < '2026-09')).toEqual([]); // К1
  });

  test('К1: every deadline keeps the id of the version of its rule (deadline_rule_id)', () => {
    const items = companyDeadlines({ company: FIRMA_A, rules: RULES, holidays: HOLIDAYS, today: TODAY });
    for (const d of items) expect(d.ruleId).toBe(ruleId(d.ruleCode));
  });

  test('К1, К2, К4: the whole list on 30.11.2026, by due date, moved off non-working days, up to 28.02.2027', () => {
    expect(list(FIRMA_A)).toEqual([
      'vat_return 2026-09 2026-10-14',
      'nra_forms_1_6 2026-09 2026-10-26', // 25.10.2026 is a Sunday (К2)
      'vat_return 2026-10 2026-11-16', // 14.11.2026 is a Saturday (К2)
      'nra_forms_1_6 2026-10 2026-11-25',
      'vat_return 2026-11 2026-12-14',
      'nra_forms_1_6 2026-11 2026-12-29', // 25, 26 (Saturday), 27 (Sunday) and 28.12.2026 are not working days
      'vat_return 2026-12 2027-01-14',
      'nra_forms_1_6 2026-12 2027-01-25',
      'vat_return 2027-01 2027-02-15', // 14.02.2027 is a Sunday (К4)
      'nra_forms_1_6 2027-01 2027-02-25',
    ]);
  });

  test('К2: a deadline on a non-working day shows the moved date', () => {
    expect(list(FIRMA_A)).toContain('vat_return 2026-10 2026-11-16'); // К2 „ДДС за 10.2026, до 16.11.2026“
    expect(list(FIRMA_A)).toContain('nra_forms_1_6 2026-09 2026-10-26'); // К2 „обр. 1 и обр. 6 за 09.2026, до 26.10.2026“
  });

  test('К3: "ДДС за 10.2026" is 14 days overdue on 30.11.2026; on 12.12.2026 "ДДС за 11.2026, до 14.12.2026" is in 2 days', () => {
    expect(daysUntil('2026-11-30', '2026-11-16')).toBe(-14); // К3 „изтекъл преди 14 дни“
    expect(list(FIRMA_A, '2026-12-12')).toContain('vat_return 2026-11 2026-12-14');
    expect(daysUntil('2026-12-12', '2026-12-14')).toBe(2); // К3 „срок след 2 дни“
    expect(daysUntil('2026-11-30', '2026-10-14')).toBe(-47); // К17 „изтекъл преди 47 дни“
    expect(daysUntil('2026-11-30', '2026-10-26')).toBe(-35); // К23 „изтекъл преди 35 дни“
    expect(daysUntil('2026-12-31', '2027-01-01')).toBe(1); // across the year
  });

  test('К4: on 30.11.2026 the window ends on 28.02.2027: "ДДС за 01.2027, до 15.02.2027" is there, "ДДС за 02.2027, до 15.03.2027" is not', () => {
    expect(deadlineWindowEnd('2026-11-30')).toBe('2027-02-28'); // К4 „3 месеца напред стигат до 28.02.2027“
    expect(list(FIRMA_A)).toContain('vat_return 2027-01 2027-02-15');
    expect(list(FIRMA_A).filter((d) => d.startsWith('vat_return 2027-02'))).toEqual([]);
  });

  test('К5: no VAT registration, no VAT deadlines', () => {
    const all = list({ ...FIRMA_A, vatRegisteredFrom: null });
    expect(all.filter((d) => d.startsWith('vat_return'))).toEqual([]);
    expect(all.filter((d) => d.startsWith('nra_forms_1_6'))).toHaveLength(5);
  });

  test('К5: "ДДС регистрация от" 01.11.2026 with start 01.09.2026: the first is "ДДС за 11.2026, до 14.12.2026"', () => {
    const vat = list({ ...FIRMA_A, vatRegisteredFrom: '2026-11-01' }).filter((d) => d.startsWith('vat_return'));
    expect(vat[0]).toBe('vat_return 2026-11 2026-12-14');
  });

  test('К5: the VAT registration ended on 15.10.2026: the last is "ДДС за 10.2026"', () => {
    const vat = list({ ...FIRMA_A, vatDeregisteredAt: '2026-10-15' }).filter((d) => d.startsWith('vat_return'));
    expect(vat.at(-1)).toBe('vat_return 2026-10 2026-11-16');
  });

  test('К6: without "Има служители" there is no обр. 1 и обр. 6', () => {
    expect(list({ ...FIRMA_A, hasEmployees: false }).filter((d) => d.startsWith('nra_forms_1_6'))).toEqual([]);
  });

  test('К24: without VAT registration and without employees the company has no legal deadline', () => {
    expect(list({ ...FIRMA_A, vatRegisteredFrom: null, hasEmployees: false })).toEqual([]);
  });

  test('К10: a new company with ДДС and start 01.11.2026 has "ДДС за 11.2026, до 14.12.2026" first', () => {
    expect(list({ ...FIRMA_A, startDate: '2026-11-01', hasEmployees: false })[0]).toBe('vat_return 2026-11 2026-12-14');
  });
});

describe('К3, К8: red when the deadline is passed or up to 3 days away (ADR-010 "Приоритет по законовия срок")', () => {
  test('К3, К22: overdue below 0, due soon from 0 to 3 days, nothing further ahead', () => {
    expect(deadlineUrgency(-14)).toBe('overdue');
    expect(deadlineUrgency(-1)).toBe('overdue');
    expect(deadlineUrgency(0)).toBe('due_soon');
    expect(deadlineUrgency(3)).toBe('due_soon');
    expect(deadlineUrgency(4)).toBeNull();
    expect(deadlineUrgency(14)).toBeNull();
  });
});

describe('К7: the reminders, never tasks', () => {
  function reminders(company: CompanyDeadlineFacts, today = TODAY) {
    return companyReminders({ company, rules: RULES, holidays: HOLIDAYS, today }).map((r) => `${r.ruleCode} ${r.period ?? '-'} ${r.dueDate ?? '-'}`);
  }

  test('К7: ГДД for 2026 until 30.06.2027, ГФО for 2026 until 30.09.2027, the next advance payment by ЗКПО and Приложение 9 with employees', () => {
    expect(reminders(FIRMA_A)).toEqual([
      'cit_quarterly_advance 2027-03 2027-04-15', // the 3rd quarter of 2026 (15.10.2026) is past; the next is Q1 2027
      'cit_annual_return 2026-12 2027-06-30', // К7 „ГДД за 2026, до 30.06.2027“
      'annual_financial_statements 2026-12 2027-09-30', // К7 „ГФО за 2026, до 30.09.2027“
      'nssi_appendix_9 - -', // its date depends on the sick leave (M9)
    ]);
  });

  test('К7: Приложение 9 only with "Има служители"', () => {
    expect(reminders({ ...FIRMA_A, hasEmployees: false }).filter((r) => r.startsWith('nssi_appendix_9'))).toEqual([]);
  });

  test('К7: the reminders do not move off a non-working day (Етапите на v1, M1)', () => {
    // 30.06.2029 is a Saturday: ГДД for 2028 stays on it.
    const later = reminders(FIRMA_A, '2028-11-30');
    expect(later).toContain('cit_annual_return 2028-12 2029-06-30');
  });

  test('К7: the reminders are none of the legal deadlines', () => {
    const codes = companyDeadlines({ company: FIRMA_A, rules: RULES, holidays: HOLIDAYS, today: TODAY }).map((d) => d.ruleCode);
    expect(new Set(codes)).toEqual(new Set(['vat_return', 'nra_forms_1_6']));
  });
});
