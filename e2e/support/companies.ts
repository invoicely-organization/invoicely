// INV-82 "Добавям фирма по ЕИК: данните от VIES и на ръка": helpers for the company tests and the scenarios S-03 to
// S-06 and S-18 step 3. Texts and field labels exactly as in the task (the table of "Какво правим" and К1–К14).
//
// Contract these tests assume (ADR-002 §8, §9; ADR-003 §1, §3). Say so in the PR if it differs; the test author decides.
// - POST /api/v1/workspaces/{workspaceId}/companies with the header Idempotency-Key and the JSON body
//   { eik, name, vatNumber?, vatRegisteredFrom?, street?, streetNo?, city?, postalCode?, region?, country?, phone?,
//     email?, startDate } (camelCase of the columns of ADR-003 §3; dates "YYYY-MM-DD") -> 201 { id, version, ... }.
//   Without the header: 400 IDEMPOTENCY_KEY_REQUIRED. Invalid input: 400 VALIDATION_FAILED. The ЕИК already in the
//   workspace: 409 ("409 конфликт ... дубликат", ADR-002 §8).
// - GET /api/v1/companies/{companyId} -> 200 { id, eik, name, vatNumber, vatRegisteredFrom, street, streetNo, city,
//   postalCode, region, country, phone, email, startDate, version, ... }; 403 without access (ADR-004).
// - PATCH /api/v1/companies/{companyId} with { <changed fields>, version } -> 200 with the new version; an old version
//   -> 409 VERSION_CONFLICT (ADR-002 §8).
// - Tables app.companies (id, workspace_id, eik, name, phone, start_date, ...) and app.company_access (company_id,
//   user_id, role, revoked_at), as ADR-003 §3 names them.
// - The screens: "Добави фирма" on "/" opens the page of two steps (INV-210): the field "ЕИК" with "Намери", then what
//   VIES gave and the other fields with "Запиши"; the card of a company is at /c/{companyId} (ADR-001 §3); every
//   text field is a textbox labelled as in the table (DateInput is a textbox, ADR-001 §6, INV-111); the search of the
//   list on "/" is a search field (role "searchbox").
import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { inTx, query } from './db';
import { apiUrl } from './env';
import { createAuthUser, newPassword, uniqueEmail, type Kantora } from './kantora';

// Made-up ЕИК with a valid check digit (task Agent notes; doc "Данните": "измислени ЕИК с вярна контролна цифра").
export const EIK = {
  invalid: '175074753', // К1: the wrong check digit (175074752 is the valid one of the table)
  firmaA: '203456783', // Фирма А ЕООД of the seeds
  firmaB: '204561239', // Фирма Б ООД of the seeds
  firmaV: '205123457', // Фирма В ЕООД of seed "Кантора Б"
  firmaG: '204567893', // Фирма Г: the fake VIES gives "Фирма Г ЕООД" (e2e/fixtures/vies.json, S-03)
  firmaD: '207345613', // Фирма Д: the fake VIES has no data (S-04 step 1)
  firmaE: '208456125', // Фирма Е: the fake VIES answers with an error (S-04 step 3)
  slow: '209234565', // the fake VIES answers after 8 s (К4: "не отговори до 5 секунди")
} as const;

export const C = {
  addCompany: 'Добави фирма', // the page "Добави фирма"
  find: 'Намери', // INV-210 К1
  otherEik: 'Друг ЕИК', // INV-210 К4
  found: 'Намерихме фирмата във VIES.', // INV-210 К3
  vatRegistered: 'регистрирана по ЗДДС', // INV-210 К3
  added: (name: string) => `${name} е добавена.`, // INV-210 К6
  errorCount: (n: number) => (n === 1 ? 'Има 1 грешка във формата' : `Има ${n} грешки във формата`), // ADR-001 §11 (INV-111)
  save: 'Запиши',
  eik: 'ЕИК',
  name: 'Име',
  vatNumber: 'ДДС номер',
  vatRegisteredFrom: 'ДДС регистрация от',
  street: 'Улица',
  streetNo: 'Номер',
  city: 'Град',
  postalCode: 'Пощенски код',
  region: 'Област',
  country: 'Държава',
  phone: 'Телефон',
  email: 'Имейл',
  startDate: 'Дата на старт',
  invalidEik: 'Невалиден ЕИК', // К1
  fromVies: 'от VIES', // К2
  viesNoData: 'Няма данни във VIES, въведи ги на ръка', // К3
  viesDown: 'VIES не отговаря, въведи данните на ръка', // К4
  required: 'Задължително поле', // К5
  keptSince: (date: string) => `Води се от ${date}`, // К6
  duplicate: 'Фирмата вече е в кантората', // К7
  notYours: 'Твоите промени не са записани.', // К10 (ADR-001 §11)
  noAccess: 'Нямаш достъп до тази фирма', // К12
  noCompanies: 'Още нямаш фирми', // К14
  firstCompany: 'Добави първата си фирма', // INV-211 К3: the first screen of a workspace without companies
  toDashboard: 'Към таблото', // INV-211 К5, К8
} as const;

// The data of the doc's seeds ("Данните"): Фирма А ЕООД with VAT registration from 01.03.2024 and start 01.09.2026;
// Фирма Б ООД without VAT, start 01.11.2026; "всички данни".
export interface CompanyInput {
  eik: string;
  name: string;
  vatNumber?: string;
  vatRegisteredFrom?: string;
  street?: string;
  streetNo?: string;
  city?: string;
  postalCode?: string;
  region?: string;
  country?: string;
  phone?: string;
  email?: string;
  startDate: string;
}

export const FIRMA_A: CompanyInput = {
  eik: EIK.firmaA, name: 'Фирма А ЕООД', vatNumber: `BG${EIK.firmaA}`, vatRegisteredFrom: '2024-03-01',
  street: 'ул. „Тестова“', streetNo: '1', city: 'София', postalCode: '1000', region: 'София-град', country: 'BG',
  phone: '+359 2 000 0000', email: 'office@firma-a.test', startDate: '2026-09-01',
};
export const FIRMA_B: CompanyInput = {
  eik: EIK.firmaB, name: 'Фирма Б ООД', street: 'бул. „Примерен“', streetNo: '25', city: 'Пловдив', postalCode: '4000',
  region: 'Пловдив', country: 'BG', phone: '+359 32 000 000', email: 'office@firma-b.test', startDate: '2026-11-01',
};
export const FIRMA_V: CompanyInput = {
  eik: EIK.firmaV, name: 'Фирма В ЕООД', vatNumber: `BG${EIK.firmaV}`, vatRegisteredFrom: '2025-01-01',
  street: 'ул. „Опитна“', streetNo: '7', city: 'Варна', postalCode: '9000', region: 'Варна', country: 'BG',
  phone: '+359 52 000 000', email: 'office@firma-v.test', startDate: '2026-10-01',
};

// The api ------------------------------------------------------------------------------------------------------

export interface Answer {
  status: number;
  body: unknown;
}

export async function call(
  token: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {},
): Promise<Answer> {
  const h: Record<string, string> = { authorization: `Bearer ${token}`, ...headers };
  if (body !== undefined) h['content-type'] = 'application/json';
  const res = await fetch(`${apiUrl()}/api/v1${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text === '' ? null : JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, body: parsed };
}

export function errorCode(a: Answer): string | undefined {
  return (a.body as { error?: { code?: string } } | null)?.error?.code;
}

export function field<T = unknown>(a: Answer, name: string): T | undefined {
  return (a.body as Record<string, T> | null)?.[name];
}

export async function postCompany(token: string, workspaceId: string, input: Partial<CompanyInput>, key: string = randomUUID()): Promise<Answer> {
  return call(token, 'POST', `/workspaces/${workspaceId}/companies`, input, { 'Idempotency-Key': key });
}

// A company created through the api (201), its id.
export async function createCompany(token: string, workspaceId: string, input: CompanyInput): Promise<string> {
  const r = await postCompany(token, workspaceId, input);
  if (r.status !== 201) throw new Error(`creating ${input.name}: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  const id = field<string>(r, 'id');
  if (typeof id !== 'string') throw new Error(`creating ${input.name}: no id in ${JSON.stringify(r.body).slice(0, 300)}`);
  return id;
}

export async function workspaceIdOf(token: string): Promise<string> {
  const me = await call(token, 'GET', '/me');
  const id = (me.body as { workspaces?: { id?: string }[] } | null)?.workspaces?.[0]?.id;
  if (typeof id !== 'string') throw new Error(`GET /me: no workspace (HTTP ${me.status})`);
  return id;
}

// The database ---------------------------------------------------------------------------------------------------

export interface CompanyRow {
  id: string;
  eik: string;
  name: string;
  phone: string | null;
}

export async function companiesOf(workspaceId: string): Promise<CompanyRow[]> {
  return query<CompanyRow>(
    'select id::text as id, eik, name, phone from app.companies where workspace_id = $1 order by id',
    [workspaceId],
  );
}

// A colleague: a second member of the workspace, with "всички фирми" (in v1 every member, ADR-004), made as the seed
// of INV-94 makes a member (no invitation screen here: that is INV-85).
export async function addColleague(k: Kantora, fullName: string, emailLocal: string): Promise<Kantora> {
  const email = uniqueEmail(emailLocal, 'kantora-test.test');
  const password = newPassword();
  const user = await createAuthUser(email, password, fullName);
  await inTx(async (c) => {
    await c.query('insert into app.users (id, created_by, email, full_name) values ($1, $1, $2, $3)', [user.id, email, fullName]);
    await c.query(
      "insert into app.workspace_members (id, created_by, workspace_id, user_id, role, all_companies) values (app.uuid_v7(), $1, $2, $3, 'accountant', true)",
      [k.userId, k.workspaceId, user.id],
    );
  });
  return { ...k, userId: user.id, email, password, fullName };
}

// The screens ----------------------------------------------------------------------------------------------------

export function box(page: Page, label: string) {
  return page.getByRole('textbox', { name: label, exact: true });
}

export function saveButton(page: Page) {
  return page.getByRole('button', { name: C.save, exact: true });
}

// INV-211 К3, К5, К8: a workspace without companies opens on "Добави първата си фирма"; "Към таблото" leads to the
// dashboard with "Още нямаш фирми" and "Добави фирма".
export async function toDashboard(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: C.firstCompany, exact: true })).toBeVisible();
  await page.getByRole('link', { name: C.toDashboard, exact: true }).click();
}

// "Добави фирма" on the dashboard. In a workspace without companies the login lands on "Добави първата си фирма", so
// "Към таблото" comes first (INV-211 К8).
export async function openAddCompany(page: Page): Promise<void> {
  const add = page.getByRole('link', { name: C.addCompany, exact: true }).or(page.getByRole('button', { name: C.addCompany, exact: true }));
  const first = page.getByRole('link', { name: C.toDashboard, exact: true });
  await expect(add.or(first).first()).toBeVisible();
  if (await first.isVisible()) await toDashboard(page);
  await add.first().click();
  await box(page, C.eik).waitFor();
}

export function findButton(page: Page) {
  return page.getByRole('button', { name: C.find, exact: true });
}

// Types the ЕИК and leaves the field, as a person does (the step "ЕИК" of INV-210).
export async function typeEik(page: Page, eik: string): Promise<void> {
  const f = box(page, C.eik);
  await f.fill(eik);
  await f.press('Tab');
}

// Types the ЕИК and presses "Намери" (INV-210 К3, К5): the step "Данни" follows when VIES has answered.
export async function findEik(page: Page, eik: string): Promise<void> {
  await box(page, C.eik).fill(eik);
  await findButton(page).click();
}

// The value next to a label in what VIES gave: "Фирма: Фирма Г ЕООД" is the term "Фирма" and its definition (INV-210 К3).
export function foundValue(page: Page, label: string) {
  return page.locator('dt', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd[1]');
}

// A date typed into a DateInput as "дд.мм.гггг" (ADR-001 §6).
export async function typeDate(page: Page, label: string, ddmmyyyy: string): Promise<void> {
  const f = box(page, label);
  await f.fill(ddmmyyyy);
  await f.press('Tab');
}

// The card shows `value` for `label`: in the field of that label when the card is a form, else as text on the page.
export async function expectShown(page: Page, label: string, value: string): Promise<void> {
  const f = box(page, label);
  if ((await f.count()) > 0) {
    await expect(f.first()).toHaveValue(value);
  } else {
    await expect(page.getByText(value, { exact: false }).first()).toBeVisible();
  }
}

export const CARD_URL = /\/c\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:[/?#]|$)/;

export function companyIdFromUrl(url: string): string {
  const m = /\/c\/([0-9a-f-]{36})/.exec(url);
  if (!m?.[1]) throw new Error(`not the card of a company: ${url}`);
  return m[1];
}

// The search of the list on "/" (К14).
export function searchBox(page: Page) {
  return page.getByRole('searchbox').first();
}
