// INV-83 "Фирмата тръгва от датата на старт: периоди и сметкоплан": helpers for e2e/scenarios/inv83-start.spec.ts and
// the scenarios S-07, S-05 step 5 and S-06 step 3. Texts exactly as in the task.
//
// Contract these tests assume (ADR-002 §8, §9; ADR-003 §3, §9, §14; ADR-005 §1). The task names the two GET routes
// (К15); the rest the test author decided. Say so in the PR if it differs.
// - POST /api/v1/workspaces/{workspaceId}/companies takes also `registeredOn` ("Регистрирана на", 'YYYY-MM-DD', optional);
//   GET /api/v1/companies/{companyId} returns also `registeredOn` and `startDateLocked` (boolean: the company has records,
//   К8); PATCH /api/v1/companies/{companyId} with { startDate, version } changes the start date (К7), 422
//   START_DATE_LOCKED when the company has records (К8). A start date or "Регистрирана на" against the rules of the
//   table (К9, К10) is refused with 400 or 422 and nothing is saved.
// - GET /api/v1/companies/{companyId}/periods -> 200 { items: [{ kind: 'accounting' | 'vat', period: 'YYYY-MM',
//   lockedAt: null | string, ... }], ... }; 403 without access (К15).
// - GET /api/v1/companies/{companyId}/chart-accounts -> 200 { items: [{ code, name, accountType: 'active' | 'passive' |
//   'bifunctional', napAccountCode, ... }], nextCursor? }; 403 without access (К15). No route writes the chart (К14).
// - Tables (ADR-003): app.periods (company_id, kind, period, locked_at; UNIQUE (company_id, kind, period)),
//   app.fiscal_years (company_id, year, start_date, end_date, status), app.chart_accounts (company_id, code, name,
//   account_type, nap_account_code), app.companies.registered_on.
// - The screens: on the card /c/{companyId} the sections „Периоди“ and „Сметкоплан“ (a tab, link or button with that
//   name), at /c/{companyId}/periods and /c/{companyId}/chart-accounts (ADR-001 §3 "всичко за фирма е под
//   /c/$companyId/..."; the API names of the task). A month is shown as "ММ.ГГГГ" with "Счетоводство" or "ДДС" and
//   "отворен"; the fiscal year with its dates "ДД.ММ.ГГГГ"; an account with its code, name, kind ("активна", "пасивна",
//   "двойна", ADR-003 §9) and code by НАП.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { apiNow } from './clock';
import { query } from './db';
import { repoRoot } from './env';

export const P = {
  periods: 'Периоди',
  chart: 'Сметкоплан',
  accounting: 'Счетоводство',
  vat: 'ДДС',
  open: 'отворен',
  locked: 'заключен',
  registeredOn: 'Регистрирана на',
  invalidDate: 'Невалидна дата', // К9
  tooLate: 'Датата на старт може да е най-късно до края на следващия месец', // К9
  tooEarly: 'Датата на старт може да е най-рано 01.01.2026', // К9
  registeredAfter: 'Не може да е след датата на старт', // К10
  lockedNote: 'Фирмата има записи. Датата на старт е заключена.', // К8
  kind: { active: 'активна', passive: 'пасивна', bifunctional: 'двойна' } as Record<string, string>, // ADR-003 §9
} as const;

export const KINDS = ['accounting', 'vat'] as const;

export const periodsPath = (companyId: string): string => `/c/${companyId}/periods`;
export const chartPath = (companyId: string): string => `/c/${companyId}/chart-accounts`;

// 'YYYY-MM' to 'MM.YYYY' as the screen shows a month.
export function shownMonth(ym: string): string {
  return `${ym.slice(5, 7)}.${ym.slice(0, 4)}`;
}

// The months from `from` to `to`, both 'YYYY-MM', in order.
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  for (;;) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    if (ym > to) return out;
    out.push(ym);
    m += 1;
    if (m === 13) {
      m = 1;
      y += 1;
    }
  }
}

// "днес е 30.11.2026": the stack clock is still on the day the task's examples count from.
export async function expectStackToday(day = '2026-11-30'): Promise<void> {
  const now = await apiNow();
  const sofiaDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Sofia' }).format(now);
  expect(sofiaDay, 'the stack clock is not on the day of the task example').toBe(day);
}

// Opens the section „Периоди“ or „Сметкоплан“ of the card that is on the page.
export async function openSection(page: Page, name: string): Promise<void> {
  await page
    .getByRole('tab', { name, exact: true })
    .or(page.getByRole('link', { name, exact: true }))
    .or(page.getByRole('button', { name, exact: true }))
    .first()
    .click();
}

// A month not preceded by a digit or a dot, so '09.2026' does not match '01.09.2026'.
function monthPattern(ym: string): RegExp {
  return new RegExp(`(^|[^0-9.])${shownMonth(ym).replace('.', '\\.')}`);
}

// The innermost element that holds the month, the kind and "отворен": its row.
export function monthRow(page: Page, ym: string, kindLabel: string) {
  return page.locator('body *').filter({ hasText: monthPattern(ym) }).filter({ hasText: kindLabel }).filter({ hasText: P.open }).last();
}

export function monthShown(page: Page, ym: string) {
  return page.getByText(monthPattern(ym));
}

// The innermost element with the code of an account (as a whole word) and its name: its row in „Сметкоплан“.
export function accountRow(page: Page, code: string, name: string) {
  return page.locator('body *').filter({ hasText: new RegExp(`(^|\\D)${code}(\\D|$)`) }).filter({ hasText: name }).last();
}

// The database ---------------------------------------------------------------------------------------------------

export interface PeriodRow {
  kind: string;
  period: string;
  lockedAt: string | null;
}

export async function periodsOf(companyId: string): Promise<PeriodRow[]> {
  return query<PeriodRow>(
    'select kind, period, locked_at::text as "lockedAt" from app.periods where company_id = $1 order by period, kind',
    [companyId],
  );
}

export interface FiscalYearRow {
  year: number;
  startDate: string;
  endDate: string;
  status: string;
}

export async function fiscalYearsOf(companyId: string): Promise<FiscalYearRow[]> {
  return query<FiscalYearRow>(
    `select year::int as year, start_date::text as "startDate", end_date::text as "endDate", status
       from app.fiscal_years where company_id = $1 order by year`,
    [companyId],
  );
}

export interface ChartRow {
  code: string;
  name: string;
  accountType: string;
  napAccountCode: string | null;
}

export async function chartOf(companyId: string): Promise<ChartRow[]> {
  return query<ChartRow>(
    `select code, name, account_type as "accountType", nap_account_code as "napAccountCode"
       from app.chart_accounts where company_id = $1 order by code`,
    [companyId],
  );
}

// The expected periods: both kinds for every month, sorted as periodsOf sorts them.
export function expectedPeriods(months: string[]): { kind: string; period: string }[] {
  return months.flatMap((period) => [...KINDS].sort().map((kind) => ({ kind, period })));
}

// The template of БАЛАНС with the corrections of INV-79 ------------------------------------------------------------

// packages/db/reference/chart_templates.csv: the machine source of chart_templates (ADR-006 §4; INV-77, INV-79).
export interface TemplateRow {
  code: string;
  name: string;
  account_type: string;
  nap_account_code: string;
  valid_to: string;
  superseded_by_id: string;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

// The current versions of the template (no valid_to, not superseded).
export function templateRows(): TemplateRow[] {
  const [header, ...body] = parseCsv(readFileSync(join(repoRoot(), 'packages/db/reference/chart_templates.csv'), 'utf8'));
  if (!header) throw new Error('chart_templates.csv is empty');
  const rows = body.map((cells) => Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ''])) as unknown as TemplateRow);
  return rows.filter((r) => r.valid_to === '' && r.superseded_by_id === '');
}

export interface Correction {
  code: string;
  field: string;
  was: string;
  became: string;
}

// The table "## Поправки" of packages/db/reference/chart_templates.check.md (INV-79, К6).
export function corrections(): Correction[] {
  const text = readFileSync(join(repoRoot(), 'packages/db/reference/chart_templates.check.md'), 'utf8');
  const section = text.split(/^## /m).find((s) => s.startsWith('Поправки'));
  if (!section) throw new Error('chart_templates.check.md has no "## Поправки"');
  return section
    .split('\n')
    .filter((l) => /^\|\s*\d/.test(l))
    .map((l) => {
      const [code = '', field = '', was = '', became = ''] = l.split('|').slice(1).map((c) => c.trim());
      return { code, field, was, became };
    });
}
