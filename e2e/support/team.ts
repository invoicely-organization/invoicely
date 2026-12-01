// INV-85 "Каня колега в кантората": helpers for the criteria tests (e2e/scenarios/inv85-ekip.spec.ts) and the
// scenarios S-10 and S-18 step 5. Texts exactly as in the criteria of INV-85.
//
// Contract these helpers assume (ADR-002 §8, §9; say so in the PR if it differs, and the test author decides):
// - POST /api/v1/workspaces/{workspaceId}/invitations, header Idempotency-Key, body { email } (team, ADR-004: always
//   all companies and the rights of the one who invites) or { email, role: 'company_owner', companyId } (owner of one
//   company, К15) -> 201 { id, email, expiresAt, link }; `link` is the full web address of the invitation and carries
//   the token, as the last segment of its path or as the query parameter `token`.
// - GET /api/v1/workspaces/{workspaceId}/invitations -> { items: [{ id, email, expiresAt }] } (the pending ones).
// - DELETE /api/v1/workspaces/{workspaceId}/invitations/{id} -> 2xx: the invitation is cancelled.
// - GET /api/v1/workspaces/{workspaceId}/members -> { items: [{ userId, fullName, email, role }] }.
// - DELETE /api/v1/workspaces/{workspaceId}/members/{userId} -> 2xx: removal, or leaving when it is one's own id.
// - POST /api/v1/invitations/{token}/accept -> 2xx; a refusal is { error: { code, message } } (ADR-002 §8).
// - The companies of INV-82 (e2e/support/companies.ts): `createCompany`; GET /api/v1/companies/{companyId} -> 200
//   { id, version } or 403; PATCH /api/v1/companies/{companyId} with { phone, version } is a write.
// - Tables (ADR-003 §3): app.invitations (id, workspace_id, email, role, token_hash, expires_at, accepted_at),
//   app.workspace_members (role, all_companies), app.workspaces (closed_at), app.companies (workspace_id),
//   app.company_access (company_id, user_id, role, revoked_at).
import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { type CompanyInput, createCompany, FIRMA_A, FIRMA_B, FIRMA_V } from './companies';
import { inTx, query } from './db';
import { apiUrl } from './env';
import { createAuthUser, newPassword, uniqueEmail, type Kantora, type LoginCredentials } from './kantora';
import { accessToken, openWorkspaceScreen } from './registration';

export const E = {
  team: 'Екип', // "Какво правим": „Кантора“ → „Екип“
  invite: 'Покани', // К1
  email: 'Имейл', // the table "Поле": Имейл
  copyLink: 'Копирай линка', // К1
  validUntil: (date: string) => `Важи до ${date}`, // К1
  creator: 'създал кантората', // "Какво правим"
  cancel: 'Отмени', // "Какво правим": the pending invitations with „Отмени“
  remove: 'Премахни', // К12, К13
  invalidEmail: 'Невалиден имейл', // К2
  alreadyMember: (email: string) => `${email} вече е в екипа`, // К2: "georgi@kantora-test.test вече е в екипа"
  used: 'Поканата вече е използвана', // К7
  expired: 'Поканата е изтекла. Поискай нова.', // К7
  cancelled: 'Поканата е отменена', // К7
  otherEmail: 'Поканата е за друг имейл', // К8
  hasCompanies: 'В твоята кантора има фирми. Първо ги премести в друга кантора, после отвори поканата пак.', // К10
  otherWorkspace: 'Вече работиш в друга кантора. Във v1 един счетоводител е в една кантора.', // К11
  removeQuestion: (name: string) => `Да премахна ли ${name} от кантората? Той губи достъпа до всички фирми.`, // К12
  noAccess: 'Нямаш достъп до тази фирма', // К12
} as const;

// The people and companies of the doc's seeds ("Регресионни сценарии (E2E)", "Данните").
export const MARIA = 'Мария Тестова';
export const GEORGI = 'Георги Тестов';
export const IVAN = 'Иван Тестов';
// The companies of the seeds and their creation are those of INV-82; Фирма Ж ЕООД is the one added after the
// invitation (a made-up ЕИК with a correct check digit).
export { createCompany, FIRMA_A, FIRMA_B, FIRMA_V };
export const FIRMA_ZH: CompanyInput = { name: 'Фирма Ж ЕООД', eik: '175074752', startDate: '2026-11-01' };

export interface ApiAnswer {
  status: number;
  body: unknown;
}

// A request to the api under /api/v1 with the token of a login; a POST that creates gets an Idempotency-Key
// (ADR-002 §8), new for every call unless one is given.
export async function call(token: string, method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<ApiAnswer> {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method === 'POST') headers['idempotency-key'] = idempotencyKey ?? randomUUID();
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

function field(body: unknown, name: string): unknown {
  return body !== null && typeof body === 'object' ? (body as Record<string, unknown>)[name] : undefined;
}

export function errorOf(answer: ApiAnswer): { code?: string; message?: string } {
  const e = field(answer.body, 'error');
  return {
    code: typeof field(e, 'code') === 'string' ? (field(e, 'code') as string) : undefined,
    message: typeof field(e, 'message') === 'string' ? (field(e, 'message') as string) : undefined,
  };
}

export function itemsOf(answer: ApiAnswer): Record<string, unknown>[] {
  const list = Array.isArray(answer.body) ? answer.body : field(answer.body, 'items');
  return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
}

// The token of an invitation link: the query parameter `token`, else the last segment of the path.
export function tokenOf(link: string): string {
  const u = new URL(link);
  const q = u.searchParams.get('token');
  if (q) return q;
  const last = u.pathname.split('/').filter((s) => s !== '').pop();
  if (!last) throw new Error(`no token in the invitation link ${link}`);
  return decodeURIComponent(last);
}

export interface Invitation {
  id: string;
  link: string;
  token: string;
  expiresAt: string;
}

export async function invite(token: string, workspaceId: string, body: Record<string, unknown>): Promise<Invitation> {
  const r = await call(token, 'POST', `/workspaces/${workspaceId}/invitations`, body);
  if (r.status !== 201) throw new Error(`POST invitations ${JSON.stringify(body)}: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  const id = field(r.body, 'id');
  const link = field(r.body, 'link');
  const expiresAt = field(r.body, 'expiresAt');
  if (typeof id !== 'string' || typeof link !== 'string' || typeof expiresAt !== 'string') {
    throw new Error(`POST invitations: no id, link or expiresAt in ${JSON.stringify(r.body).slice(0, 400)}`);
  }
  return { id, link, token: tokenOf(link), expiresAt };
}

export function accept(token: string, invitationToken: string): Promise<ApiAnswer> {
  return call(token, 'POST', `/invitations/${encodeURIComponent(invitationToken)}/accept`);
}

// A write on a company (INV-82 PATCH /companies/{companyId}): reads the version and changes the phone.
export async function writeCompany(token: string, companyId: string, phone = '+359 2 000 0001'): Promise<number> {
  const got = await call(token, 'GET', `/companies/${companyId}`);
  if (got.status !== 200) return got.status;
  return (await call(token, 'PATCH', `/companies/${companyId}`, { phone, version: field(got.body, 'version') })).status;
}

export interface Person extends LoginCredentials {
  userId: string;
  fullName: string;
}

// A person with a confirmed account in Supabase Auth and nothing in the api yet: no user row, no workspace.
export async function personWithoutWorkspace(fullName: string, emailLocal: string, emailDomain = 'kantora-test.test'): Promise<Person> {
  const email = uniqueEmail(emailLocal, emailDomain);
  const password = newPassword();
  const user = await createAuthUser(email, password, fullName);
  return { userId: user.id, email, password, fullName };
}

// A second member of a workspace, seeded in the database as an accepted team invitation leaves it (role accountant,
// all companies, an accountant access to each company of the workspace).
export async function seedMember(k: Kantora, fullName: string, emailLocal: string): Promise<Person> {
  const p = await personWithoutWorkspace(fullName, emailLocal);
  await inTx(async (c) => {
    await c.query('insert into app.users (id, created_by, email, full_name) values ($1, $1, $2, $3)', [p.userId, p.email, fullName]);
    await c.query(
      "insert into app.workspace_members (id, created_by, workspace_id, user_id, role, all_companies) values (app.uuid_v7(), $1, $2, $3, 'accountant', true)",
      [k.userId, k.workspaceId, p.userId],
    );
  });
  return p;
}

// An owner of one company (`company_owner`; not a member of the workspace; ADR-004 "Покани"), as an accepted owner
// invitation leaves him: his user row and his access to the company, granted by `grantedBy`.
export async function seedOwnerAccess(
  companyId: string,
  grantedBy: string,
  owner: { userId: string; email: string; fullName: string },
): Promise<void> {
  await inTx(async (c) => {
    await c.query('insert into app.users (id, created_by, email, full_name) values ($1, $1, $2, $3)', [owner.userId, owner.email, owner.fullName]);
    await c.query(
      `insert into app.company_access (id, created_by, company_id, user_id, role, granted_by)
       values (app.uuid_v7(), $1, $2, $3, 'company_owner', $1)`,
      [grantedBy, companyId, owner.userId],
    );
  });
}

export function tokenFor(p: LoginCredentials): Promise<string> {
  return accessToken(p.email, p.password);
}

// The database. -----------------------------------------------------------------------------------------------------

export interface MembershipRow {
  workspaceId: string;
  role: string;
  allCompanies: boolean;
  closedAt: string | null;
}

export function membershipsOf(userId: string): Promise<MembershipRow[]> {
  return query<MembershipRow>(
    `select m.workspace_id::text as "workspaceId", m.role, m.all_companies as "allCompanies", w.closed_at::text as "closedAt"
       from app.workspace_members m join app.workspaces w on w.id = m.workspace_id
      where m.user_id = $1
      order by m.workspace_id`,
    [userId],
  );
}

export interface AccessRow {
  companyId: string;
  role: string;
  revokedAt: string | null;
}

export function accessOf(userId: string): Promise<AccessRow[]> {
  return query<AccessRow>(
    `select company_id::text as "companyId", role, revoked_at::text as "revokedAt"
       from app.company_access where user_id = $1 order by company_id, created_at`,
    [userId],
  );
}

export function invitationsFor(workspaceId: string, email: string): Promise<{ id: string; acceptedAt: string | null }[]> {
  return query<{ id: string; acceptedAt: string | null }>(
    'select id::text as id, accepted_at::text as "acceptedAt" from app.invitations where workspace_id = $1 and lower(email) = lower($2)',
    [workspaceId, email],
  );
}

// The workspaces a user created (created_by), so "нова кантора не се създава" counts also one without a membership.
export async function workspacesCreatedBy(userId: string): Promise<number> {
  const [r] = await query<{ n: number }>('select count(*)::int as n from app.workspaces where created_by = $1', [userId]);
  return r?.n ?? 0;
}

// The screens. ------------------------------------------------------------------------------------------------------

// „Кантора“ → „Екип“.
export async function openTeam(page: Page): Promise<void> {
  await openWorkspaceScreen(page);
  await page
    .getByRole('tab', { name: E.team, exact: true })
    .or(page.getByRole('link', { name: E.team, exact: true }))
    .or(page.getByRole('button', { name: E.team, exact: true }))
    .first()
    .click();
}

// „Покани“: opens the form when the email field is not shown yet, types the email and presses „Покани“.
export async function inviteOnScreen(page: Page, email: string, double = false): Promise<void> {
  const emailField = page.getByLabel(E.email, { exact: true });
  if (!(await emailField.isVisible())) await page.getByRole('button', { name: E.invite, exact: true }).first().click();
  await emailField.fill(email);
  const submit = page.getByRole('button', { name: E.invite, exact: true }).last();
  if (double) await submit.dblclick();
  else await submit.click();
}

// The row of a member or of an invitation on „Екип“.
export function rowOf(page: Page, text: string) {
  return page.locator('tr, li, [role="row"], [role="listitem"]').filter({ hasText: text });
}

// The open dialog (ConfirmDialog of INV-111: role "alertdialog" or "dialog").
export function openDialog(page: Page) {
  return page.getByRole('alertdialog').or(page.getByRole('dialog')).first();
}

// Answers the question of „Премахни“ with its action, by name (the dialog also has „Откажи“ and the X).
export async function confirmRemoval(page: Page, fullName: string): Promise<void> {
  const dialog = openDialog(page);
  await expect(dialog).toContainText(E.removeQuestion(fullName)); // К12
  await dialog.getByRole('button', { name: E.remove, exact: true }).click();
}

// The invitee comes back from the letter of the confirmation: its link leads to the login, which leads back to the
// invitation (К4: "потвърдя го и вляза"). Nothing here opens the invitation link again.
export async function confirmAndLogIn(page: Page, confirmationLink: string, who: LoginCredentials): Promise<void> {
  await page.goto(confirmationLink);
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await page.getByLabel(E.email, { exact: true }).fill(who.email);
  await page.getByLabel('Парола', { exact: true }).fill(who.password);
  await page.getByRole('button', { name: 'Вход', exact: true }).click();
}
