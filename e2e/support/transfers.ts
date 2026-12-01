// INV-87 "Местя фирма в друга кантора": helpers for the criteria tests (e2e/scenarios/inv87-premestvane.spec.ts) and
// the scenarios S-17 and S-18 step 7. Texts exactly as in the criteria of INV-87.
//
// Contract these helpers assume (ADR-002 §8, §9 and the proposal of the Agent notes for the routes §9 lacks; say so in
// the PR if it differs, and the test author decides):
// - POST /api/v1/companies/{companyId}/transfers, header Idempotency-Key, body { email } -> 201 the transfer
//   { id, companyId, companyName, fromWorkspaceName, toEmail, status, requestedAt, version }. An empty email, an email
//   of nobody in another workspace and an email of a member of the same workspace: 400 VALIDATION_FAILED with the
//   field `email` in details.fields. A second pending request of the company: 409 TRANSFER_ALREADY_PENDING.
// - GET /api/v1/companies/{companyId}/transfers?status=pending -> { items: [transfer], nextCursor }.
// - POST /api/v1/companies/{companyId}/transfers/{transferId}/cancel, Idempotency-Key, { version } -> 200 the transfer.
// - GET /api/v1/workspaces/{workspaceId}/transfers?status=pending -> the requests to move a company INTO the workspace.
// - POST /api/v1/workspaces/{workspaceId}/transfers/{transferId}/accept and .../decline, Idempotency-Key, { version }
//   -> 200 the transfer. A request that is not pending any more: 409 TRANSFER_NOT_PENDING; an operation of the company
//   in progress: 409 COMPANY_HAS_RUNNING_JOBS; a company of the target workspace with the same ЕИК: 409
//   EIK_ALREADY_IN_WORKSPACE. Not a member of the workspace: 403.
// - Tables: app.company_transfers (ADR-003 §3: company_id, from_workspace_id, to_workspace_id, to_email, requested_by,
//   requested_at, accepted_by, accepted_at, status), app.operations (ADR-003 §19: company_id, kind, status,
//   requested_by), app.companies.workspace_id, app.company_access (role, revoked_at).
// - The audit (ADR-003 §19; ADR-004 S12 т. 3 "одитът записва преместването"): an event row per action,
//   event_kind 'company_transfer.requested' | '.accepted' | '.declined' | '.cancelled', with the transfer, the company
//   and both workspaces in `changes`; the row changes of company_transfers, companies and company_access by the trigger.
import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { call, createCompany, FIRMA_A, FIRMA_B, FIRMA_V, type Answer, type CompanyInput } from './companies';
import { inTx, query } from './db';
import { web } from './env';
import { type Kantora } from './kantora';
import { accessToken } from './registration';
import { addColleague } from './companies';

export const T = {
  move: 'Премести в друга кантора', // К15: the link and the title of the dialog
  intro: (company: string) => `${company} минава в другата кантора с всичките си данни, щом неин член приеме.`, // К15
  email: 'Имейл на член на другата кантора', // К15: the one field
  send: 'Изпрати заявката', // К15: the orange button
  close: 'Отказ', // К15: white with an outline
  waiting: (email: string) => `Чака приемане от ${email}`, // К1, К16
  cancel: 'Откажи заявката', // К1, К16
  sent: (email: string) => `Заявката е изпратена до ${email}.`, // К16
  cancelled: 'Заявката е отменена.', // К16
  required: 'Задължително поле', // К2
  noWorkspace: 'Няма кантора с член с този имейл', // К2
  sameWorkspace: 'Фирмата вече е в тази кантора', // К2
  alreadyPending: 'Фирмата вече има чакаща заявка за преместване', // К3
  rowTitle: (company: string, workspace: string) => `Заявка за преместване: ${company} от ${workspace}`, // К4, К17
  requestedAt: (dateTime: string) => `поискана на ${dateTime}`, // К17
  chip: 'чака приемане', // К17
  accept: 'Приеми', // К4, К17
  decline: 'Откажи', // К4, К17
  accepted: (company: string) => `${company} е в твоята кантора.`, // К18
  declined: 'Заявката е отказана.', // К18
  runningJobs: 'Фирмата има операция в ход. Опитай пак след края ѝ.', // К10
  notPending: 'Заявката вече не е активна', // К11
  eikInWorkspace: 'В кантората вече има фирма с този ЕИК', // К12
  noAccess: 'Нямаш достъп до тази фирма', // К6
} as const;

// The people of the seeds: two members in А and in Б, one in the third workspace (the "Готово е, когато" of INV-87).
export const PEOPLE = {
  maria: 'Мария Тестова',
  petar: 'Петър Тестов',
  ivan: 'Иван Тестов',
  elena: 'Елена Тестова',
  georgi: 'Георги Тестов',
} as const;

export interface Person extends Kantora {
  token: string;
}

export interface Seed {
  // Кантора А: Мария (creator) and Петър (an invited colleague), with Фирма А ЕООД (and Фирма Б ООД).
  maria: Person;
  petar: Person;
  // Кантора Б: Иван (creator) and Елена (a colleague) (with Фирма В ЕООД).
  ivan: Person;
  elena: Person;
  // The third workspace: Георги.
  georgi: Person;
  firmaA: string;
  // Фирма Б ООД in А and Фирма В ЕООД in Б only when a test asks for them (a company costs its chart and months):
  // empty otherwise.
  firmaB: string;
  firmaV: string;
}

export interface SeedOptions {
  readonly firmaB?: boolean;
  readonly firmaV?: boolean;
}

type KantoraFixture = (o?: { name?: string; fullName?: string; emailLocal?: string; emailDomain?: string }) => Promise<Kantora>;

async function withToken(k: Kantora): Promise<Person> {
  return { ...k, token: await accessToken(k.email, k.password) };
}

// The seeds "Кантора А" and "Кантора Б" of the doc, each with a second member, and a third workspace. The colleagues
// are members before the companies are made, so the creation of a company gives them their accesses (ADR-004 т. 3).
export async function seedThree(kantora: KantoraFixture, options: SeedOptions = {}): Promise<Seed> {
  const a = await kantora({ name: 'Кантора А', fullName: PEOPLE.maria, emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const b = await kantora({ name: 'Кантора Б', fullName: PEOPLE.ivan, emailLocal: 'ivan', emailDomain: 'kantora-b.test' });
  const c = await kantora({ name: 'Кантора Трета', fullName: PEOPLE.georgi, emailLocal: 'georgi', emailDomain: 'kantora-v.test' });
  const [maria, petar, ivan, elena, georgi] = await Promise.all([
    withToken(a),
    addColleague(a, PEOPLE.petar, 'petar').then(withToken),
    withToken(b),
    addColleague(b, PEOPLE.elena, 'elena').then(withToken),
    withToken(c),
  ]);
  const [firmaA, firmaB, firmaV] = await Promise.all([
    createCompany(maria.token, maria.workspaceId, FIRMA_A),
    options.firmaB === true ? createCompany(maria.token, maria.workspaceId, FIRMA_B) : Promise.resolve(''),
    options.firmaV === true ? createCompany(ivan.token, ivan.workspaceId, FIRMA_V) : Promise.resolve(''),
  ]);
  return { maria, petar, ivan, elena, georgi, firmaA, firmaB, firmaV };
}

// The api ------------------------------------------------------------------------------------------------------

function key(given?: string): Record<string, string> {
  return { 'Idempotency-Key': given ?? randomUUID() };
}

export function requestTransfer(token: string, companyId: string, email: string, idempotencyKey?: string): Promise<Answer> {
  return call(token, 'POST', `/companies/${companyId}/transfers`, { email }, key(idempotencyKey));
}

export function companyTransfers(token: string, companyId: string, status = 'pending'): Promise<Answer> {
  return call(token, 'GET', `/companies/${companyId}/transfers?status=${status}`);
}

export function incomingTransfers(token: string, workspaceId: string, status = 'pending'): Promise<Answer> {
  return call(token, 'GET', `/workspaces/${workspaceId}/transfers?status=${status}`);
}

export function cancelTransfer(token: string, companyId: string, transferId: string, version = 1, idempotencyKey?: string): Promise<Answer> {
  return call(token, 'POST', `/companies/${companyId}/transfers/${transferId}/cancel`, { version }, key(idempotencyKey));
}

export function acceptTransfer(token: string, workspaceId: string, transferId: string, version = 1, idempotencyKey?: string): Promise<Answer> {
  return call(token, 'POST', `/workspaces/${workspaceId}/transfers/${transferId}/accept`, { version }, key(idempotencyKey));
}

export function declineTransfer(token: string, workspaceId: string, transferId: string, version = 1, idempotencyKey?: string): Promise<Answer> {
  return call(token, 'POST', `/workspaces/${workspaceId}/transfers/${transferId}/decline`, { version }, key(idempotencyKey));
}

// A request that is created (201), its id.
export async function requested(token: string, companyId: string, email: string): Promise<string> {
  const r = await requestTransfer(token, companyId, email);
  if (r.status !== 201) throw new Error(`POST transfers: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  const id = (r.body as { id?: unknown } | null)?.id;
  if (typeof id !== 'string') throw new Error(`POST transfers: no id in ${JSON.stringify(r.body).slice(0, 400)}`);
  return id;
}

export function items(a: Answer): Record<string, unknown>[] {
  const list = (a.body as { items?: unknown } | null)?.items;
  return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
}

export function errorOf(a: Answer): { code?: string; message?: string; fields: { path: string; message: string }[] } {
  const e = (a.body as { error?: { code?: string; message?: string; details?: { fields?: unknown } } } | null)?.error;
  const fields = Array.isArray(e?.details?.fields) ? (e.details.fields as { path: string; message: string }[]) : [];
  return { code: e?.code, message: e?.message, fields };
}

// The names of the companies of the dashboard of a workspace (GET /workspaces/{id}/dashboard).
export async function dashboardNames(token: string, workspaceId: string): Promise<string[]> {
  const r = await call(token, 'GET', `/workspaces/${workspaceId}/dashboard?q=`);
  const list = (r.body as { companies?: { items?: { companyName?: string }[] } } | null)?.companies?.items ?? [];
  return list.map((c) => c.companyName ?? '');
}

// The database ---------------------------------------------------------------------------------------------------

export interface TransferRow {
  id: string;
  companyId: string;
  fromWorkspaceId: string;
  toWorkspaceId: string;
  toEmail: string;
  requestedBy: string;
  requestedAt: string;
  acceptedBy: string | null;
  acceptedAt: string | null;
  status: string;
}

export function transfersOf(companyId: string): Promise<TransferRow[]> {
  return query<TransferRow>(
    `select id::text as id, company_id::text as "companyId", from_workspace_id::text as "fromWorkspaceId",
            to_workspace_id::text as "toWorkspaceId", to_email as "toEmail", requested_by::text as "requestedBy",
            requested_at::text as "requestedAt", accepted_by::text as "acceptedBy", accepted_at::text as "acceptedAt", status
       from app.company_transfers where company_id = $1 order by requested_at, id`,
    [companyId],
  );
}

export async function workspaceOfCompany(companyId: string): Promise<string | null> {
  const [r] = await query<{ w: string }>('select workspace_id::text as w from app.companies where id = $1', [companyId]);
  return r?.w ?? null;
}

// The companies of the given workspaces (К5: "броят фирми не се сменя"; other scenarios add companies of their own at
// the same time, so the count is of the workspaces of the move).
export async function companyCount(workspaceIds: readonly string[]): Promise<number> {
  const [r] = await query<{ n: number }>('select count(*)::int as n from app.companies where workspace_id = any($1::uuid[])', [
    [...workspaceIds],
  ]);
  return r?.n ?? 0;
}

export interface AccessOfCompany {
  userId: string;
  role: string;
  revokedAt: string | null;
}

export function accessesOf(companyId: string): Promise<AccessOfCompany[]> {
  return query<AccessOfCompany>(
    `select user_id::text as "userId", role, revoked_at::text as "revokedAt"
       from app.company_access where company_id = $1 order by created_at, id`,
    [companyId],
  );
}

// The active role of a user in a company; null without one.
export async function activeRole(companyId: string, userId: string): Promise<string | null> {
  const rows = (await accessesOf(companyId)).filter((a) => a.userId === userId && a.revokedAt === null);
  return rows[0]?.role ?? null;
}

// An operation of the company in progress (ADR-003 §19; К10), as a long operation of a later stage leaves it.
export async function operationOf(companyId: string, requestedBy: string, status: 'queued' | 'running'): Promise<string> {
  const [r] = await query<{ id: string }>(
    `insert into app.operations (id, company_id, kind, status, requested_by)
     values (app.uuid_v7(), $1, 'bank.import', $2, $3) returning id::text as id`,
    [companyId, status, requestedBy],
  );
  if (!r) throw new Error('the operation was not made');
  return r.id;
}

export async function finishOperation(id: string): Promise<void> {
  await query("update app.operations set status = 'succeeded', finished_at = now() where id = $1", [id]);
}

// An owner of the company (`company_owner`; not a member of the workspace; ADR-004 "Покани"), as an accepted owner
// invitation leaves him.
export async function seedCompanyOwner(companyId: string, grantedBy: string): Promise<string> {
  return inTx(async (c) => {
    const id = randomUUID();
    await c.query("insert into app.users (id, created_by, email, full_name) values ($1, $1, $2, 'Собственик Тестов')", [
      id,
      `owner.${id.slice(0, 8)}@firma-a.test`,
    ]);
    await c.query(
      `insert into app.company_access (id, created_by, company_id, user_id, role, granted_by)
       values (app.uuid_v7(), $1, $2, $3, 'company_owner', $1)`,
      [grantedBy, companyId, id],
    );
    return id;
  });
}

// Holds the row of a request locked while `actions` start, as a slow first action would: the actions sent meanwhile all
// reach the row before any of them changes it, so "at the same time" does not depend on the speed of the machine (К11).
export async function whileRowLocked<T>(transferId: string, actions: () => Promise<T>, holdMs = 1000): Promise<T> {
  let release: () => void = () => undefined;
  const released = new Promise<void>((r) => {
    release = r;
  });
  let locked: () => void = () => undefined;
  const isLocked = new Promise<void>((r) => {
    locked = r;
  });
  const holder = inTx(async (c) => {
    await c.query('select id from app.company_transfers where id = $1 for update', [transferId]);
    locked();
    await released;
  });
  await isLocked;
  const running = actions();
  await new Promise((r) => setTimeout(r, holdMs));
  release();
  await holder;
  return running;
}

export interface TransferEvent {
  at: string;
  actorUserId: string | null;
  workspaceId: string | null;
  eventKind: string;
  changes: Record<string, unknown>;
}

// The audit events of the transfers of a company (К13).
export function transferEvents(companyId: string): Promise<TransferEvent[]> {
  return query<TransferEvent>(
    `select a.at::text as at, a.actor_user_id::text as "actorUserId", a.workspace_id::text as "workspaceId",
            a.event_kind as "eventKind", a.changes
       from app.audit_log a
      where a.action = 'event' and a.event_kind like 'company_transfer.%' and a.changes ->> 'companyId' = $1
      order by a.at, a.id`,
    [companyId],
  );
}

export interface AuditRowOf {
  actorUserId: string | null;
  tableName: string;
  rowId: string;
  action: string;
  changes: Record<string, unknown>;
}

// The row changes the trigger wrote for the company, its accesses and its transfers (К13).
export function companyAuditRows(companyId: string): Promise<AuditRowOf[]> {
  return query<AuditRowOf>(
    `select a.actor_user_id::text as "actorUserId", a.table_name as "tableName", a.row_id::text as "rowId", a.action, a.changes
       from app.audit_log a
      where a.company_id = $1 and a.table_name in ('companies', 'company_access', 'company_transfers')
      order by a.at, a.id`,
    [companyId],
  );
}

// The screens ----------------------------------------------------------------------------------------------------

export async function openCard(page: Page, companyId: string): Promise<void> {
  await page.goto(web(`/c/${companyId}`));
}

// „Премести в друга кантора“ at the bottom of „Данни на фирмата“ (a link or a button that looks like one).
export function moveLink(page: Page) {
  return page.getByRole('main').getByRole('button', { name: T.move, exact: true }).or(page.getByRole('main').getByRole('link', { name: T.move, exact: true }));
}

export function moveDialog(page: Page) {
  return page.getByRole('dialog', { name: T.move });
}

// Opens the dialog, types the email and presses „Изпрати заявката“.
export async function sendRequest(page: Page, email: string): Promise<void> {
  const dialog = moveDialog(page);
  if (!(await dialog.isVisible())) await moveLink(page).first().click();
  await dialog.getByLabel(T.email, { exact: true }).fill(email);
  await dialog.getByRole('button', { name: T.send, exact: true }).click();
}

export function toast(page: Page, text: string) {
  return page.locator('[data-sonner-toast]', { hasText: text });
}

// The row of a request on „Табло“ (К17): an outlined card with its title.
export function requestRow(page: Page, company: string, workspace: string) {
  return page.locator('[data-slot="card"]', { hasText: T.rowTitle(company, workspace) });
}

// The colour of a class of the theme, read from a probe element (as in inv211-parvi-vhod.spec.ts).
export async function colourOf(page: Page, cls: string, property: 'backgroundColor' | 'color'): Promise<string> {
  return page.evaluate(
    ([c, p]) => {
      const probe = document.createElement('span');
      probe.className = c;
      document.body.append(probe);
      const value = getComputedStyle(probe)[p];
      probe.remove();
      return value;
    },
    [cls, property] as const,
  );
}

// The names of the buttons and links in <main> painted in the main (orange) colour of the theme, the pointer off them.
export async function orangeIn(page: Page, scope = 'main'): Promise<string[]> {
  await page.mouse.move(0, 0);
  const primary = await colourOf(page, 'bg-primary', 'backgroundColor');
  return page.locator(scope).locator('button, a').evaluateAll(
    (els, colour) => els.filter((el) => getComputedStyle(el).backgroundColor === colour).map((el) => (el.textContent ?? '').trim()),
    primary,
  );
}

// A white button with an outline (Button variant `outline`: the background of the page and the line of the theme).
export async function expectOutlined(page: Page, button: ReturnType<Page['getByRole']>): Promise<void> {
  await page.mouse.move(0, 0);
  const white = await colourOf(page, 'bg-background', 'backgroundColor');
  const look = await button.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, shadow: getComputedStyle(el).boxShadow }));
  expect(look.bg).toBe(white);
  expect(look.shadow).not.toBe('none');
}

// "30.11.2026, 10:15" of a moment, in Sofia time (ADR-001 §7).
export function sofiaDateTime(moment: string): string {
  const at = new Date(moment.replace(' ', 'T').replace(/\+00$/, 'Z'));
  const d = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', year: 'numeric' }).format(at);
  const t = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
  return `${d.replaceAll('/', '.')}, ${t}`;
}

export { FIRMA_A, FIRMA_B, FIRMA_V, createCompany, type CompanyInput };
