// INV-81 К10–К15: @invoicely/domain/calendar gives the legal deadline for a rule and a month, without database or
// network (Agent notes, ADR-002 §2: "функцията получава правилото и неработните дни като аргументи").
//
// Contract assumed (the task gives the behaviour, not these names; the test author decided them, see the PR):
// - packages/domain/src/calendar/index.ts exports
//     dueDate(rule, period, holidays): string
//   rule: one row of app.deadline_rules as it is in packages/db/reference/deadline_rules.json (the reference file of
//         К9; the shape of `formula` is the implementer's);
//   period: the month of the obligation as text 'YYYY-MM' (К15). For a yearly obligation it is the last month of the
//         year ('2026-12' is ГФО for 2026), for a quarterly one the last month of the quarter ('2028-03' is Q1 2028),
//         for Приложение 9 the month the sick leave was presented;
//   holidays: the non-working days as text 'YYYY-MM-DD' (the `date` of the rows in packages/db/reference/holidays.json);
//   returns the due date as text 'YYYY-MM-DD' (К15); an invalid month throws (К15).
// - The reference files are JSON arrays of rows, keys = column names (snake_case), dates as 'YYYY-MM-DD', empty = null.
// - The rule codes: vat_return (ДДС), nra_forms_1_6 (обр. 1 и обр. 6), pit_tax (данъкът по ЗДДФЛ), nssi_appendix_9
//   (Приложение 9), cit_quarterly_advance (авансови вноски по ЗКПО), cit_annual_return (ГДД), annual_financial_statements
//   (ГФО). The same codes are asserted in e2e/reference-data.test.mjs (К2).
import { afterEach, describe, expect, test } from 'vitest';
import { dueDate } from './index.js';

// packages/domain has no @types/node (ADR-002: domain has no I/O); the test reads files through
// process.getBuiltinModule (Node >= 22.3) and types here only what it uses.
interface TestFs {
  readFileSync(path: string, encoding: 'utf8'): string;
  readdirSync(path: string): string[];
  statSync(path: string): { isDirectory(): boolean };
}
declare const process: {
  env: Record<string, string | undefined>;
  getBuiltinModule(id: 'node:fs'): TestFs;
};
declare global {
  interface ImportMeta {
    url: string;
  }
}
const fs = process.getBuiltinModule('node:fs');

// This folder (packages/domain/src/calendar/) and packages/db/reference/, as file paths.
const CALENDAR_DIR = decodeURIComponent(import.meta.url.replace(/^file:\/\//, '').replace(/[^/]*$/, ''));
const REFERENCE_DIR = CALENDAR_DIR.replace(/packages\/domain\/src\/calendar\/$/, 'packages/db/reference/');

// Whether the relative import `spec` of the file `from` resolves inside calendar/.
function staysInside(from: string, spec: string): boolean {
  const parts = from.replace(/[^/]*$/, '').split('/').filter((p) => p !== '');
  for (const seg of spec.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.' && seg !== '') parts.push(seg);
  }
  return `/${parts.join('/')}/`.startsWith(CALENDAR_DIR);
}

interface ReferenceRow {
  id: string;
  code: string;
  valid_to: string | null;
  superseded_by_id: string | null;
  date?: string;
}

function readRows(file: string): ReferenceRow[] {
  const rows: ReferenceRow[] = JSON.parse(fs.readFileSync(`${REFERENCE_DIR}${file}`, 'utf8'));
  return rows;
}

// The version in force from 2026 on: not corrected and without an end (task: valid_from 2026-01-01 for deadline_rules).
function rule(code: string): ReferenceRow {
  const found = readRows('deadline_rules.json').filter((r) => r.code === code && r.superseded_by_id === null && r.valid_to === null);
  expect(found.length, `deadline_rules.json has ${found.length} rules in force with code ${code}`).toBe(1);
  const [row] = found;
  if (row === undefined) throw new Error(`no rule ${code}`);
  return row;
}

function holidays(): string[] {
  return readRows('holidays.json')
    .filter((r) => r.superseded_by_id === null)
    .map((r) => r.date)
    .filter((d): d is string => typeof d === 'string');
}

const due = (code: string, period: string): string => dueDate(rule(code), period, holidays());

// Every example of К10–К14 with its expected date, written as in the criterion.
const CASES: ReadonlyArray<{ k: string; code: string; period: string; expected: string }> = [
  { k: 'К10', code: 'vat_return', period: '2026-11', expected: '2026-12-14' }, // К10
  { k: 'К10', code: 'vat_return', period: '2026-10', expected: '2026-11-16' }, // К10: 14.11 е събота
  { k: 'К10', code: 'vat_return', period: '2027-02', expected: '2027-03-15' }, // К10: 14.03 е неделя
  { k: 'К11', code: 'nra_forms_1_6', period: '2026-09', expected: '2026-10-26' }, // К11: 25.10 е неделя
  { k: 'К11', code: 'pit_tax', period: '2026-09', expected: '2026-10-26' }, // К11: 25.10 е неделя
  { k: 'К12', code: 'nra_forms_1_6', period: '2026-11', expected: '2026-12-29' }, // К12
  { k: 'К13', code: 'nssi_appendix_9', period: '2026-12', expected: '2027-01-10' }, // К13: не се мести
  { k: 'К14', code: 'annual_financial_statements', period: '2026-12', expected: '2027-09-30' }, // К14
  { k: 'К14', code: 'annual_financial_statements', period: '2027-12', expected: '2028-09-30' }, // К14: събота
  { k: 'К14', code: 'cit_quarterly_advance', period: '2028-03', expected: '2028-04-15' }, // К14: събота
];

describe('К10: the VAT deadline is the 14th of the next month, moved to the next working day', () => {
  test('К10: VAT for 2026-11 is due 2026-12-14', () => {
    expect(due('vat_return', '2026-11')).toBe('2026-12-14'); // К10
  });

  test('К10: VAT for 2026-10 is due 2026-11-16 because 14.11.2026 is a Saturday', () => {
    expect(due('vat_return', '2026-10')).toBe('2026-11-16'); // К10
  });

  test('К10: VAT for 2027-02 is due 2027-03-15 because 14.03.2027 is a Sunday', () => {
    expect(due('vat_return', '2027-02')).toBe('2027-03-15'); // К10; also ADR-006 §1 example
  });
});

describe('К11: forms 1 and 6 and the tax under ЗДДФЛ are due the 25th, moved to the next working day', () => {
  test('К11: forms 1 and 6 for 2026-09 are due 2026-10-26 because 25.10.2026 is a Sunday', () => {
    expect(due('nra_forms_1_6', '2026-09')).toBe('2026-10-26'); // К11
  });

  test('К11: the tax under ЗДДФЛ for 2026-09 is due 2026-10-26 because 25.10.2026 is a Sunday', () => {
    expect(due('pit_tax', '2026-09')).toBe('2026-10-26'); // К11
  });
});

describe('К12: forms 1 and 6 for 2026-11 skip Christmas, the weekend and 28.12 (КТ чл. 154, ал. 2)', () => {
  // The task lets this test in once 28.12.2026 is checked in the source. КТ чл. 154, ал. 2: when an official holiday
  // falls on a rest day, the next first working day is a rest day; 26.12.2026 is a Saturday, 27.12 a Sunday, so
  // 28.12.2026 (Monday) is a rest day. The holiday itself must be in holidays.json (asserted there too).
  test('К12: 28.12.2026 is a non-working day in the reference holidays', () => {
    expect(holidays()).toContain('2026-12-28'); // К12; КТ чл. 154, ал. 2
  });

  test('К12: forms 1 and 6 for 2026-11 are due 2026-12-29', () => {
    expect(due('nra_forms_1_6', '2026-11')).toBe('2026-12-29'); // К12
  });
});

describe('К13: Приложение 9 is due the 10th and is not moved', () => {
  test('К13: Приложение 9 for a sick leave presented in 2026-12 is due 2027-01-10 although it is a Sunday', () => {
    expect(due('nssi_appendix_9', '2026-12')).toBe('2027-01-10'); // К13
  });
});

describe('К14: the yearly and quarterly reminders are not moved', () => {
  test('К14: ГФО for 2026 is due 2027-09-30', () => {
    expect(due('annual_financial_statements', '2026-12')).toBe('2027-09-30'); // К14
  });

  test('К14: ГФО for 2027 is due 2028-09-30 although it is a Saturday', () => {
    expect(due('annual_financial_statements', '2027-12')).toBe('2028-09-30'); // К14
  });

  test('К14: the ЗКПО advance payment for Q1 2028 is due 2028-04-15 although it is a Saturday', () => {
    expect(due('cit_quarterly_advance', '2028-03')).toBe('2028-04-15'); // К14
  });
});

describe('К15: text dates, the same results in every time zone, an invalid month is an error', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  for (const tz of ['Europe/Sofia', 'America/Los_Angeles']) {
    test(`К15: with TZ=${tz} every deadline of К10–К14 is the same text date`, () => {
      process.env.TZ = tz;
      // The switch took effect: on 01.01.2026 Sofia is UTC+2 (offset -120), Los Angeles UTC-8 (offset 480).
      expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(tz === 'Europe/Sofia' ? -120 : 480);
      for (const c of CASES) {
        const result = due(c.code, c.period);
        expect(typeof result, `${c.k} ${c.code} ${c.period}`).toBe('string'); // К15: "излизат като текст"
        expect(result, `${c.k} ${c.code} ${c.period}`).toMatch(/^\d{4}-\d{2}-\d{2}$/); // К15: YYYY-MM-DD
        expect(result, `${c.k} ${c.code} ${c.period} with TZ=${tz}`).toBe(c.expected); // К10–К14
      }
    });
  }

  test('К15: the month 2026-13 is an error, not a date', () => {
    expect(() => dueDate(rule('vat_return'), '2026-13', holidays())).toThrow(); // К15
  });

  test('К15: calendar imports nothing outside packages/shared', () => {
    const files: string[] = [];
    const walk = (d: string): void => {
      for (const name of fs.readdirSync(d)) {
        const path = `${d}${name}`;
        if (fs.statSync(path).isDirectory()) walk(`${path}/`);
        else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(path);
      }
    };
    walk(CALENDAR_DIR);
    expect(files.length, 'calendar has no source files').toBeGreaterThan(0);
    const specifier = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;
    const bad: string[] = [];
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      for (const m of text.matchAll(specifier)) {
        const spec = m[1] ?? '';
        if (spec === '@invoicely/shared' || spec.startsWith('@invoicely/shared/')) continue; // К15; ADR-002 §2
        if (spec.startsWith('.') && staysInside(f, spec)) continue; // a relative import inside calendar/
        bad.push(`${f.slice(CALENDAR_DIR.length)} imports ${spec}`);
      }
    }
    expect(bad).toEqual([]); // К15: "calendar не импортира нищо извън packages/shared"
  });
});
