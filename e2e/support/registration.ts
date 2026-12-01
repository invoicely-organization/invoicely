// INV-80: helpers for the registration on the local stack: a login to Supabase Auth for a token (the api side of the
// criteria), the api with that token, the workspace of a user in the database, and the screens of the registration and
// of "Кантора" in the browser. Texts exactly as in the criteria of INV-80.
import { expect, type Page } from '@playwright/test';
import { query } from './db';
import { anonKey, apiUrl, supabaseUrl } from './env';

export const R = {
  register: 'Създай профил', // К1; INV-211 К1: the link of the login (was "Регистрация")
  registerSubmit: 'Създай профил', // К1; INV-211 К1: the button of the form (was "Регистрирай се")
  name: 'Име', // the table "Име (регистрация)"
  email: 'Имейл', // the table "Имейл (регистрация)"
  password: 'Парола', // the table "Парола (регистрация)"
  sent: (email: string) => `Пратихме ти писмо на ${email}. Потвърди имейла и влез.`, // К1, К8
  required: 'Задължително поле', // К2, К11
  invalidEmail: 'Невалиден имейл', // К2
  min8: 'Поне 8 знака', // К2
  confirmFirst: 'Първо потвърди имейла си. Пратихме ти писмо.', // К3
  workspaceOf: (name: string) => `Кантора: ${name}`, // К4, К10, К15
  noCompanies: 'Още нямаш фирми', // К4
  firstCompany: 'Добави първата си фирма', // INV-211 К3: the first screen of a workspace without companies
  workspaceScreen: 'Кантора', // "Какво правим": екран „Кантора“
  workspaceName: 'Име на кантората', // the table "Име на кантората (екран „Кантора“)"
  save: 'Запиши', // S-02 step 6
  max200: 'До 200 знака', // К11
} as const;

// "Мария Тестова" of К1 and of the doc's seeds.
export const MARIA_NAME = 'Мария Тестова';
// К10: the new name.
export const NEW_WORKSPACE_NAME = 'Счетоводна кантора Тест';

// A login to Supabase Auth with the password, as the web does it; returns the access token for the api.
export async function accessToken(email: string, password: string): Promise<string> {
  const res = await fetch(`${supabaseUrl()}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey(), 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`login of ${email} to Supabase Auth: HTTP ${res.status} ${text.slice(0, 300)}`);
  const body = JSON.parse(text) as { access_token?: unknown };
  if (typeof body.access_token !== 'string') throw new Error(`no access_token for ${email}`);
  return body.access_token;
}

export interface ApiAnswer {
  status: number;
  body: unknown;
}

// A request to the api under /api/v1 with the token of a login.
export async function api(token: string, method: string, path: string, body?: unknown): Promise<ApiAnswer> {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${apiUrl()}/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text === '' ? null : JSON.parse(text);
  } catch {
    // not JSON: keep the text
  }
  return { status: res.status, body: parsed };
}

export interface WorkspaceRow {
  id: string;
  name: string;
  version: number;
  role: string;
  allCompanies: boolean;
}

// The workspaces of a user with the user's membership in each, read as the stack's superuser.
export async function workspacesOf(userId: string): Promise<WorkspaceRow[]> {
  return query<WorkspaceRow>(
    `select w.id::text as id, w.name, w.version, m.role, m.all_companies as "allCompanies"
       from app.workspace_members m join app.workspaces w on w.id = m.workspace_id
      where m.user_id = $1
      order by w.id`,
    [userId],
  );
}

// The screens. -------------------------------------------------------------------------------------------------

export function registrationForm(page: Page) {
  return {
    name: page.getByLabel(R.name, { exact: true }),
    email: page.getByLabel(R.email, { exact: true }),
    password: page.getByLabel(R.password, { exact: true }),
    submit: page.getByRole('button', { name: R.registerSubmit, exact: true }),
  };
}

// On the login screen: "Създай профил" (a link or a button; INV-211 К1).
export async function openRegistration(page: Page): Promise<void> {
  await page
    .getByRole('link', { name: R.register, exact: true })
    .or(page.getByRole('button', { name: R.register, exact: true }))
    .first()
    .click();
}

export async function register(page: Page, name: string, email: string, password: string): Promise<void> {
  const f = registrationForm(page);
  await f.name.fill(name);
  await f.email.fill(email);
  await f.password.fill(password);
  await f.submit.click();
}

export function topBar(page: Page) {
  return page.getByRole('banner');
}

// INV-109 К21, К24: „Кантора: {име}“ is a row of the menu of the avatar (the trigger with aria-haspopup="menu" in the
// top bar), and the top bar itself has no pill „Кантора: …“. Opens the menu, waits for the row, closes the menu.
export async function expectWorkspaceInAvatarMenu(page: Page, name: string): Promise<void> {
  await expect(topBar(page)).not.toContainText(R.workspaceOf(name));
  await withAvatarMenu(page, async () => {
    await expect(page.getByRole('menuitem', { name: R.workspaceOf(name), exact: true })).toBeVisible({ timeout: 2_000 });
  });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
}

// Runs `inMenu` with the menu of the avatar open. As a person, it first waits for the screen under the top bar; a screen
// that has just come may still take the focus to its field (INV-211 К3), and an open menu closes when the focus leaves
// it, so the menu is opened again until `inMenu` passes.
async function withAvatarMenu(page: Page, inMenu: () => Promise<void>): Promise<void> {
  await expect(page.getByRole('main').getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(async () => {
    if ((await page.getByRole('menu').count()) === 0) await topBar(page).locator('[aria-haspopup="menu"]').first().click();
    await inMenu();
  }).toPass({ timeout: 15_000 });
}

// The screen "Кантора": a link or button "Кантора", or (INV-109 К21) the row „Кантора: {име}“ of the menu of the
// avatar (withAvatarMenu).
export async function openWorkspaceScreen(page: Page): Promise<void> {
  const direct = page
    .getByRole('link', { name: R.workspaceScreen, exact: true })
    .or(page.getByRole('button', { name: R.workspaceScreen, exact: true }));
  if ((await direct.count()) > 0) {
    await direct.first().click();
  } else {
    await withAvatarMenu(page, async () => {
      await page.getByRole('menuitem', { name: new RegExp(`^${R.workspaceScreen}:`) }).first().click({ timeout: 2_000 });
    });
  }
  await page.getByLabel(R.workspaceName, { exact: true }).waitFor();
}
