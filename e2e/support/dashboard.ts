// INV-88 "Таблото „Всички фирми“ и блокът „Днес“": helpers of the tests of the task (e2e/scenarios/inv88-tablo.spec.ts)
// and of the scenarios S-13 and S-14. Texts exactly as in the task (К1–К26) and in the doc "Регресионни сценарии (E2E)".
//
// Contract these tests assume (ADR-001 §8; ADR-002 §5, §9; ADR-003 §17; the registry of packages/shared, dashboard.ts):
// - GET /api/v1/workspaces/{workspaceId}/dashboard?q=&state=red|yellow|green|red_yellow&cursor=<digits> -> 200
//   { asOf, counts: { red, yellow, green, total }, today: [company] (≤ 10), week: [upcoming], later: [upcoming],
//     companies: { items: [company], nextCursor } } (pages of 100); 403 for a workspace the user is not a member of.
//   company: { companyId, companyName, eik, role, state ('red' | 'yellow' | 'green'), nextAction: { kind, period,
//   dueDate, daysLeft, blockingFindings, criticalFindings, warningFindings, documentsToReview } | null }.
//   upcoming: { ruleCode, reminder, period, dueDate, daysLeft, movedFrom, movedBecause ('saturday' | 'sunday' |
//   'holiday' | null), companyCount, companies: [{ companyId, companyName }] (the first three by name) }.
// - app.company_states (ADR-003 §17): company_id, refreshed_at, updated_at, state, next_action_kind,
//   next_action_period, next_due_date, blocking_findings, critical_findings, warning_findings, documents_to_review;
//   written by tasks.refresh and at the end of the findings of a run; a company without a row counts as green.
// - The screen "/" (task "Какво правим", К18–К26): h1 „Табло“ and „Всички фирми“ under it; the searchbox
//   „Търси фирма или ЕИК“ and the link „Добави фирма“ (hidden under 768 px: the phone is read-only, К15); three tiles,
//   buttons with aria-pressed whose name starts with „Спешно“, „Има работа“, „Наред“ (KpiTile); the regions (a section
//   named by its h2) „Днес“ and „Следващите 7 дни“, whose rows are ListRow of components (data-slot="list-row"); the day
//   labels and „По-късно“ are h3 (SectionLabel); the list is a table named „Всички фирми“ with the columns „Фирма“ and
//   „Какво остава“.
import { expect, type Locator, type Page } from '@playwright/test';
import { type Answer, call, type CompanyInput, createCompany } from './companies';
import { inTx } from './db';
import { web } from './env';
import type { Kantora, KantoraOptions } from './kantora';
import { accessToken } from './registration';

export const B = {
  title: 'Табло', // К18
  subtitle: 'Всички фирми', // К18
  search: 'Търси фирма или ЕИК', // К18
  addCompany: 'Добави фирма', // К18, К23
  red: 'Спешно', // К1, К24
  yellow: 'Има работа', // К1, К24
  green: 'Наред', // К1, К24
  redLine: 'срок до 3 дни или блокираща находка', // К24
  yellowLine: 'находки или срок до 7 дни', // К24
  greenLine: (total: number) => `от ${total} фирми`, // К24: "„от 300 фирми“ (общият брой фирми)"
  label: { red: 'спешно', yellow: 'има работа', green: 'наред' }, // К1–К5: "Цветът винаги е с надписа"
  today: 'Днес', // К7
  seeAll: (n: number) => `Виж всички (${n})`, // К7
  open: 'Отвори', // К8, К17, К26
  noWorkToday: 'Днес няма спешна работа', // К12
  week: 'Следващите 7 дни', // К9, К19
  later: 'По-късно', // К19
  noDeadlinesThisWeek: 'Няма срокове тази седмица.', // К19
  deadlineCount: (n: number) => (n === 1 ? '1 срок' : `${n} срока`), // К22
  list: 'Всички фирми', // К26: the table
  firm: 'Фирма', // К26: a column
  whatsLeft: 'Какво остава', // К26: a column
  eik: (eik: string) => `ЕИК ${eik}`, // К26
  noCompanies: 'Още нямаш фирми', // К12
  noMatch: 'Няма фирми по търсенето', // К12
  reminder: 'напомняне', // К9
  nap: 'НАП', // К25
  noi: 'НОИ', // К25
  vat: (mmYyyy: string) => `ДДС за ${mmYyyy}`, // К2, К4, К9, К17
  forms: (mmYyyy: string) => `обр. 1 и обр. 6 за ${mmYyyy}`, // К20
  gdd: (year: string) => `ГДД за ${year}`, // К9
  overdueBy: (n: number) => `изтекъл преди ${n} ${n === 1 ? 'ден' : 'дни'}`, // К2, К7
  inDays: (n: number) => `срок след ${n} дни`, // К4
  // К17: "12 фирми: Фирма А ЕООД, Фирма Б ООД, Фирма В ЕООД и др."; "2 фирми: Фирма А ЕООД, Фирма Б ООД".
  firms: (count: number, names: readonly string[]) => `${count} фирми: ${names.join(', ')}${count > names.length ? ' и др.' : ''}`,
  laterTitle: (ddmm: string, title: string) => `${ddmm} · ${title}`, // К19: "14.12 · ДДС за 11.2026"
  saturday: (ddmm: string) => `${ddmm} е събота`, // К20
  sunday: (ddmm: string) => `${ddmm} е неделя`, // К20
  holiday: (ddmm: string) => `${ddmm} е почивен ден`, // К20
} as const;

// The api ----------------------------------------------------------------------------------------------------------

export type DashboardState = 'red' | 'yellow' | 'green';

export interface NextAction {
  kind: string;
  period: string | null;
  dueDate: string | null;
  daysLeft: number | null;
  blockingFindings: number;
  criticalFindings: number;
  warningFindings: number;
  documentsToReview: number;
}

export interface DashboardCompany {
  companyId: string;
  companyName: string;
  eik: string;
  role: string;
  state: DashboardState;
  nextAction: NextAction | null;
}

export interface Upcoming {
  ruleCode: string;
  reminder: boolean;
  period: string;
  dueDate: string;
  daysLeft: number;
  movedFrom: string | null;
  movedBecause: 'saturday' | 'sunday' | 'holiday' | null;
  companyCount: number;
  companies: { companyId: string; companyName: string }[];
}

export interface Dashboard {
  asOf: string;
  counts: { red: number; yellow: number; green: number; total: number };
  today: DashboardCompany[];
  week: Upcoming[];
  later: Upcoming[];
  companies: { items: DashboardCompany[]; nextCursor: string | null };
}

export interface DashboardQuery {
  q?: string | undefined;
  state?: DashboardState | 'red_yellow' | undefined;
  cursor?: string | undefined;
}

export async function getDashboard(token: string, workspaceId: string, query: DashboardQuery = {}): Promise<Answer> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined) params.set(k, v);
  const qs = params.toString();
  return call(token, 'GET', `/workspaces/${workspaceId}/dashboard${qs === '' ? '' : `?${qs}`}`);
}

export async function dashboard(token: string, workspaceId: string, query: DashboardQuery = {}): Promise<Dashboard> {
  const r = await getDashboard(token, workspaceId, query);
  expect(r.status, JSON.stringify(r.body).slice(0, 500)).toBe(200);
  return r.body as Dashboard;
}

// Waits until the dashboard answers `check` (the state is written by the background refresh and checks).
export async function waitDashboard(
  token: string,
  workspaceId: string,
  check: (d: Dashboard) => boolean,
  query: DashboardQuery = {},
  timeout = 60_000,
): Promise<Dashboard> {
  let last: Dashboard | undefined;
  await expect
    .poll(
      async () => {
        last = await dashboard(token, workspaceId, query);
        return check(last);
      },
      { timeout, intervals: [250, 500, 1_000] },
    )
    .toBe(true);
  if (last === undefined) throw new Error('no answer of the dashboard');
  return last;
}

// Every company of the list, page after page (the cursor of `companies.nextCursor`).
export async function allCompanies(token: string, workspaceId: string, query: DashboardQuery = {}): Promise<DashboardCompany[]> {
  const out: DashboardCompany[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    const d = await dashboard(token, workspaceId, { ...query, cursor });
    out.push(...d.companies.items);
    if (d.companies.nextCursor === null) return out;
    cursor = d.companies.nextCursor;
  }
  throw new Error('the list did not end in 20 pages');
}

export function companyOf(d: Dashboard, name: string): DashboardCompany | undefined {
  return d.companies.items.find((c) => c.companyName === name);
}

export function stateOf(d: Dashboard, name: string): DashboardState | undefined {
  return companyOf(d, name)?.state;
}

// The row of `ruleCode` for `period` in „Следващите 7 дни“ or „По-късно“.
export function upcomingOf(list: readonly Upcoming[], ruleCode: string, period: string): Upcoming[] {
  return list.filter((u) => u.ruleCode === ruleCode && u.period === period);
}

// Made-up ЕИК (the doc "Данните": "измислени ЕИК с вярна контролна цифра") -----------------------------------------

// A 9-digit ЕИК with its check digit, by the rule the api checks (isValidEik of @invoicely/domain/vat, INV-82 К1): the
// weights 1..8 mod 11; a remainder of 10 takes the weights 3..10 mod 11, and 10 again gives 0. 17507475 gives 175074752.
export function eikOf(first8: string): string {
  if (!/^\d{8}$/.test(first8)) throw new Error(`not 8 digits: ${first8}`);
  const d = [...first8].map(Number);
  const sum = (from: number) => d.reduce((s, x, i) => s + x * (i + from), 0) % 11;
  let check = sum(1);
  if (check === 10) {
    check = sum(3);
    if (check === 10) check = 0;
  }
  return `${first8}${check}`;
}

// The ЕИК of the n-th made-up company of a test: 4 digits of the test and 4 of n (up to 10 000 companies a test).
export function testEik(prefix: number, n: number): string {
  return eikOf(`${String(prefix).padStart(4, '0')}${String(n).padStart(4, '0')}`);
}

// The seeds ----------------------------------------------------------------------------------------------------------

// The data of a company "всички данни" (INV-82 К5; the checks of INV-84 find nothing missing).
const WITHOUT_CITY = {
  street: 'ул. „Тестова“',
  streetNo: '1',
  region: 'София-град',
  country: 'BG',
  phone: '+359 2 000 0000',
} as const;
export const ALL_DATA = { ...WITHOUT_CITY, city: 'София', postalCode: '1000' } as const;

// A company created through the api, as a person adds it, so its refresh and its checks run (INV-86, INV-84).
// `vat`: a VAT registration from 01.03.2024 with the number BG + ЕИК; `employees`: „Има служители“ (on by default);
// `noCity`: all the data but the city and the postal code (the check of INV-84 then warns „Липсват данни за фактура“).
export interface NewCompany {
  name: string;
  eik: string;
  startDate: string;
  vat?: boolean;
  employees?: boolean;
  noCity?: boolean;
}

export async function addCompany(token: string, workspaceId: string, c: NewCompany): Promise<string> {
  const input: CompanyInput & { hasEmployees?: boolean } = {
    eik: c.eik,
    name: c.name,
    startDate: c.startDate,
    ...(c.vat === true ? { vatNumber: `BG${c.eik}`, vatRegisteredFrom: '2024-03-01' } : {}),
    ...(c.noCity === true ? WITHOUT_CITY : ALL_DATA),
    ...(c.employees === undefined ? {} : { hasEmployees: c.employees }),
  };
  return createCompany(token, workspaceId, input);
}

export interface Tablo {
  maria: Kantora;
  token: string;
  red: string; // Фирма Червена ЕООД
  yellow: string; // Фирма Жълта ООД
  green: string; // Фирма Зелена ЕООД
}

export const TABLO = {
  red: 'Фирма Червена ЕООД',
  yellow: 'Фирма Жълта ООД',
  green: 'Фирма Зелена ЕООД',
} as const;

// Seed „Кантора Табло“ (doc "Данните"): Мария Тестова; Фирма Червена ЕООД (start 01.09.2026, ДДС, nothing submitted),
// Фирма Жълта ООД (start 01.11.2026, without the city and the postal code), Фирма Зелена ЕООД (start 01.11.2026, ДДС, all
// the data). „Има служители“ stays on (the default). Waits until the three states are there: red, yellow (after the
// check finds the missing data) and green.
export async function seedTablo(kantora: (o?: KantoraOptions) => Promise<Kantora>): Promise<Tablo> {
  const maria = await kantora({ name: 'Кантора Табло', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-tablo.test' });
  const token = await accessToken(maria.email, maria.password);
  const red = await addCompany(token, maria.workspaceId, { name: TABLO.red, eik: testEik(8801, 1), startDate: '2026-09-01', vat: true });
  const yellow = await addCompany(token, maria.workspaceId, { name: TABLO.yellow, eik: testEik(8801, 2), startDate: '2026-11-01', noCity: true });
  const green = await addCompany(token, maria.workspaceId, { name: TABLO.green, eik: testEik(8801, 3), startDate: '2026-11-01', vat: true });
  await waitDashboard(token, maria.workspaceId, (d) =>
    stateOf(d, TABLO.red) === 'red' && stateOf(d, TABLO.yellow) === 'yellow' && stateOf(d, TABLO.green) === 'green' &&
    companyOf(d, TABLO.green)?.nextAction?.kind === 'vat_return');
  return { maria, token, red, yellow, green };
}

// A fast seed straight into the database (the stack's superuser): companies of the workspace of `k` with an accountant
// access of its user, a row of company_states with the given state, and the open deadline ДДС за 11.2026 (14.12.2026),
// as tasks.refresh would leave them on 30.11.2026 for a company with start 01.11.2026, a VAT registration and no
// employees. No background job touches them (none was sent). Red: a critical finding; yellow: a warning. Returns the ids
// in the order of `companies`.
export interface FastCompany {
  name: string;
  eik: string;
  state: DashboardState;
}

export async function seedFast(k: Kantora, companies: readonly FastCompany[]): Promise<string[]> {
  return inTx(async (c) => {
    const made = await c.query<{ id: string; eik: string }>(
      `insert into app.companies (id, created_by, workspace_id, eik, name, vat_number, vat_registered_from, street, street_no,
                                  city, postal_code, country, phone, start_date, settings)
       select app.uuid_v7(), $1, $2, x.eik, x.name, 'BG' || x.eik, '2024-03-01', 'ул. „Тестова“', '1', 'София', '1000', 'BG',
              '+359 2 000 0000', '2026-11-01', '{"hasEmployees": false}'::jsonb
         from unnest($3::text[], $4::text[]) as x (eik, name)
       returning id::text as id, eik`,
      [k.userId, k.workspaceId, companies.map((x) => x.eik), companies.map((x) => x.name)],
    );
    const idOf = new Map(made.rows.map((r) => [r.eik, r.id]));
    const ids = companies.map((x) => {
      const id = idOf.get(x.eik);
      if (id === undefined) throw new Error(`the company ${x.name} was not created`);
      return id;
    });
    await c.query(
      `insert into app.company_access (id, created_by, company_id, user_id, role, granted_by)
       select app.uuid_v7(), $1, x.id, $1, 'accountant', $1 from unnest($2::uuid[]) as x (id)`,
      [k.userId, ids],
    );
    await c.query(
      `insert into app.deadlines (id, company_id, rule_code, deadline_rule_id, period, due_date)
       select app.uuid_v7(), x.id, 'vat_return',
              (select r.id from app.deadline_rules r where r.code = 'vat_return' and r.superseded_by_id is null
                order by r.valid_from desc limit 1),
              '2026-11', '2026-12-14'
         from unnest($1::uuid[]) as x (id)`,
      [ids],
    );
    await c.query(
      `insert into app.company_states (company_id, refreshed_at, updated_at, state, next_action_kind, next_action_period,
                                       next_due_date, blocking_findings, critical_findings, warning_findings,
                                       documents_to_review)
       select x.id, now(), now(), x.state, 'vat_return', '2026-11', '2026-12-14', 0,
              case when x.state = 'red' then 1 else 0 end, case when x.state = 'yellow' then 1 else 0 end, 0
         from unnest($1::uuid[], $2::text[]) as x (id, state)`,
      [ids, companies.map((x) => x.state)],
    );
    return ids;
  });
}

// The state of a company changed on the server, as a refresh would change it (К14).
export async function setState(companyId: string, state: DashboardState): Promise<void> {
  await inTx(async (c) => {
    await c.query(
      `update app.company_states set state = $2, critical_findings = case when $2 = 'red' then 1 else 0 end,
              warning_findings = case when $2 = 'yellow' then 1 else 0 end, updated_at = now()
        where company_id = $1`,
      [companyId, state],
    );
  });
}

// A member of the workspace of `k` who sees only `companies` (ADR-004: the access is a record per company; here not
// "всички фирми"): the user, the membership with all_companies off and an accountant access to each of them.
export async function memberOf(k: Kantora, person: { userId: string; email: string; fullName: string }, companies: readonly string[]): Promise<void> {
  await inTx(async (c) => {
    await c.query('insert into app.users (id, created_by, email, full_name) values ($1, $1, $2, $3)', [person.userId, person.email, person.fullName]);
    await c.query(
      "insert into app.workspace_members (id, created_by, workspace_id, user_id, role, all_companies) values (app.uuid_v7(), $1, $2, $3, 'accountant', false)",
      [k.userId, k.workspaceId, person.userId],
    );
    await c.query(
      `insert into app.company_access (id, created_by, company_id, user_id, role, granted_by)
       select app.uuid_v7(), $1, x.id, $2, 'accountant', $1 from unnest($3::uuid[]) as x (id)`,
      [k.userId, person.userId, companies],
    );
  });
}

// An open finding of `severity` with its open task, as checks.run and tasks.applyFindings leave them (ADR-010). The code
// is of no real check, so a run of the checks does not close it (the rule 4 of ADR-010 closes only the findings of the
// checks that ran).
export async function openFindingWithTask(companyId: string, severity: 'blocking' | 'critical' | 'warning', message: string): Promise<void> {
  await inTx(async (c) => {
    const f = await c.query<{ id: string }>(
      `insert into app.findings (id, company_id, check_code, fingerprint, entity_type, entity_id, severity, source, message)
       values (app.uuid_v7(), $1, 'test.inv88', $2, 'company', $1, $2, 'rule', $3) returning id::text as id`,
      [companyId, severity, message],
    );
    await c.query(
      `insert into app.tasks (id, company_id, kind, title, priority, severity, check_code, finding_id)
       values (app.uuid_v7(), $1, 'finding', $2, $3, $4, 'test.inv88', $5)`,
      [companyId, message, severity === 'warning' ? 'low' : 'medium', severity, f.rows[0]?.id],
    );
  });
}

// The screen -------------------------------------------------------------------------------------------------------

export function main(page: Page): Locator {
  return page.getByRole('main');
}

export function searchField(page: Page): Locator {
  return main(page).getByRole('searchbox', { name: B.search, exact: true });
}

export function addCompanyLink(page: Page): Locator {
  return main(page).getByRole('link', { name: B.addCompany, exact: true });
}

// A tile by its label; `n` also checks the big number right after the label in its name („Спешно 4 …“).
export function tile(page: Page, label: string, n?: number): Locator {
  const name = n === undefined ? new RegExp(`^${label}`) : new RegExp(`^${label}\\s*${n}(\\D|$)`);
  return main(page).getByRole('button', { name });
}

// The big number of a tile: the first number after its label in its name.
export async function tileNumber(page: Page, label: string): Promise<number> {
  const text = (await tile(page, label).textContent()) ?? '';
  const m = new RegExp(`^\\s*${label}\\s*(\\d+)`).exec(text);
  if (m?.[1] === undefined) throw new Error(`no number in the tile ${label}: ${text}`);
  return Number(m[1]);
}

export function todayRegion(page: Page): Locator {
  return main(page).getByRole('region', { name: B.today, exact: true });
}

export function weekRegion(page: Page): Locator {
  return main(page).getByRole('region', { name: B.week, exact: true });
}

// The rows (ListRow of components) of a region.
export function rowsIn(region: Locator): Locator {
  return region.locator('[data-slot="list-row"]');
}

export function rowWith(region: Locator, text: string): Locator {
  return rowsIn(region).filter({ hasText: text });
}

export function seeAll(page: Page, n: number): Locator {
  return todayRegion(page).getByRole('button', { name: B.seeAll(n), exact: true });
}

// The list "Всички фирми" (К26) and the row of a company in it.
export function allFirms(page: Page): Locator {
  return main(page).getByRole('table', { name: B.list, exact: true });
}

export function firmRow(page: Page, name: string): Locator {
  return allFirms(page).getByRole('row').filter({ hasText: name });
}

// The names of the companies in the rows of the list, in their order (a row carries „ЕИК …“ under the name).
export async function firmNames(page: Page, names: readonly string[]): Promise<string[]> {
  const texts = await allFirms(page).getByRole('row').filter({ hasText: /ЕИК \d{9}/ }).allTextContents();
  return texts.map((t) => names.find((n) => t.includes(n)) ?? t);
}

export async function firmRowCount(page: Page): Promise<number> {
  return allFirms(page).getByRole('row').filter({ hasText: /ЕИК \d{9}/ }).count();
}

// The first ancestor of the element with a background of its own: its colour and the radius of its corners.
export async function surfaceOf(locator: Locator): Promise<{ bg: string; radius: number }> {
  return locator.evaluate((el) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)') return { bg: cs.backgroundColor, radius: parseFloat(cs.borderTopLeftRadius) };
    }
    return { bg: 'rgba(0, 0, 0, 0)', radius: 0 };
  });
}

// INV-88 К16, S-05 step 4: „Данни на фирмата“ from the menu „Още“ of the company (INV-109 К15, К23); until that menu is
// merged, the card is opened by its address /c/{companyId} (К16: "Докато менюто с „Още“ ... не е слято").
export async function openCardData(page: Page, companyId: string): Promise<void> {
  const more = page.getByRole('button', { name: 'Още', exact: true });
  if ((await more.count()) > 0) {
    await more.first().click();
    const item = page.getByRole('menuitem', { name: 'Данни на фирмата', exact: true });
    await item.or(page.getByRole('link', { name: 'Данни на фирмата', exact: true })).first().click();
    return;
  }
  await page.goto(web(`/c/${companyId}`));
}
