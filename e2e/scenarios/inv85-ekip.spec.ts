// INV-85 "Каня колега в кантората": one test per criterion К1–К17 against the local stack (real Supabase Auth, the
// local mailbox, the api and the database). К18 is the scenarios S-10 (s10-kanya-kolega.spec.ts) and S-18 step 5
// (s18-odit.inv-85.spec.ts). The contract these tests assume is at the top of e2e/support/team.ts.
//
// Data: Мария Тестова, creator of "Кантора А"; Георги Тестов invited; Иван Тестов of "Кантора Б" (doc "Регресионни
// сценарии (E2E)", "Данните"). The companies are made through the route of INV-82 (POST .../companies), so a company
// added after the invitation goes the way of ADR-004 "Регистрация и фирми" т. 3.
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, web, webUrl } from '../support/env';
import { query } from '../support/db';
import { newPassword, uniqueEmail, type Kantora } from '../support/kantora';
import { expectWorkspaceInAvatarMenu, openRegistration, R, registrationForm } from '../support/registration';
import {
  accept, accessOf, call, confirmAndLogIn, confirmRemoval, createCompany, E, errorOf, FIRMA_A, FIRMA_B, FIRMA_V, FIRMA_ZH,
  GEORGI, invite, inviteOnScreen, invitationsFor, itemsOf, IVAN, MARIA, membershipsOf, openTeam, personWithoutWorkspace,
  rowOf, seedMember, tokenFor, workspacesCreatedBy, writeCompany, type Person,
} from '../support/team';
import type { Browser, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test.skip(!isLocal, 'local stack only');

type KantoraFixture = (o?: { name?: string; fullName?: string; emailLocal?: string; emailDomain?: string }) => Promise<Kantora>;

const mariaOf = (kantora: KantoraFixture) =>
  kantora({ name: 'Кантора А', fullName: MARIA, emailLocal: 'maria', emailDomain: 'kantora-a.test' });
const ivanOf = (kantora: KantoraFixture) =>
  kantora({ name: 'Кантора Б', fullName: IVAN, emailLocal: 'ivan', emailDomain: 'kantora-b.test' });

// Георги without an account in the api, invited by Мария, accepting through the api.
async function georgiAccepted(maria: Kantora): Promise<{ georgi: Person; georgiToken: string }> {
  const georgi = await personWithoutWorkspace(GEORGI, 'georgi');
  const inv = await invite(await tokenFor(maria), maria.workspaceId, { email: georgi.email });
  const georgiToken = await tokenFor(georgi);
  const r = await accept(georgiToken, inv.token);
  expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
  return { georgi, georgiToken };
}

// Opens an invitation link in the browser and logs in when the link leads to the login.
async function openInvitationAs(page: Page, link: string, who: { email: string; password: string }): Promise<void> {
  await page.goto(link);
  const email = page.getByLabel(R.email, { exact: true });
  const login = page.getByRole('button', { name: 'Вход', exact: true });
  await expect(email.or(loggedIn(page)).first()).toBeVisible();
  if ((await login.count()) > 0 && (await email.isVisible())) {
    await logIn(page, who);
    if (!page.url().startsWith(link)) await page.goto(link);
  }
}

function sofiaDate(iso: string): string {
  return new Intl.DateTimeFormat('bg-BG', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', year: 'numeric' })
    .format(new Date(iso))
    .replace(/\s?г\.?$/, '');
}

async function mariaInBrowser(page: Page, maria: Kantora): Promise<void> {
  await page.goto(web('/'));
  await logIn(page, maria);
  await expectWorkspaceInAvatarMenu(page, 'Кантора А'); // INV-109 К21: in the menu of the avatar
}

test('К1: "Покани" with a colleague\'s email shows the link, "Копирай линка" and "Важи до 07.12.2026"; no choice of companies or rights; a double click gives one invitation', async ({ page, kantora }) => {
  const maria = await mariaOf(kantora);
  const email = uniqueEmail('georgi', 'kantora-test.test');
  await mariaInBrowser(page, maria);
  await openTeam(page);
  await page.getByRole('button', { name: E.invite, exact: true }).first().click();
  await expect(page.getByLabel(E.email, { exact: true })).toBeVisible();
  // К1: "Избор на фирми или права няма": the form has only the email.
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await inviteOnScreen(page, email, true); // К1: "Двоен клик на „Покани“"
  await expect(page.getByRole('button', { name: E.copyLink, exact: true })).toBeVisible(); // К1
  await expect(page.getByRole('status').getByText(E.validUntil('07.12.2026'))).toBeVisible(); // К1: "днес е 30.11.2026"
  const shown = await page.evaluate(
    () => `${document.body.innerText} ${[...document.querySelectorAll('input, textarea')].map((i) => (i as HTMLInputElement).value).join(' ')}`,
  );
  expect(shown).toContain(webUrl()); // К1: "виждам линка"
  await page.waitForTimeout(500);
  expect(await invitationsFor(maria.workspaceId, email)).toHaveLength(1); // К1: "дава една покана"
  // The api: 7 days from 30.11.2026 (ADR-003 §3, ADR-004 "Покани").
  const [row] = await query<{ expiresAt: string }>(
    'select expires_at::text as "expiresAt" from app.invitations where workspace_id = $1 and lower(email) = lower($2)',
    [maria.workspaceId, email],
  );
  expect(sofiaDate(row?.expiresAt ?? '')).toBe('07.12.2026'); // К1
});

test('К1: the same Idempotency-Key twice gives one invitation, valid until 07.12.2026', async ({ kantora }) => {
  const maria = await mariaOf(kantora);
  const token = await tokenFor(maria);
  const email = uniqueEmail('georgi', 'kantora-test.test');
  const key = randomUUID();
  const [a, b] = await Promise.all([
    call(token, 'POST', `/workspaces/${maria.workspaceId}/invitations`, { email }, key),
    call(token, 'POST', `/workspaces/${maria.workspaceId}/invitations`, { email }, key),
  ]);
  expect([a.status, b.status].filter((s) => s === 201).length).toBeGreaterThanOrEqual(1);
  expect(await invitationsFor(maria.workspaceId, email)).toHaveLength(1); // К1: "една покана"
  const created = a.status === 201 ? a : b;
  expect(sofiaDate(String((created.body as { expiresAt?: unknown }).expiresAt))).toBe('07.12.2026'); // К1
});

test('К2: an email without "@" shows "Невалиден имейл"; a member\'s email shows "{имейл} вече е в екипа" and no invitation is made', async ({ page, kantora }) => {
  const maria = await mariaOf(kantora);
  const georgi = await seedMember(maria, GEORGI, 'georgi');
  await mariaInBrowser(page, maria);
  await openTeam(page);
  await inviteOnScreen(page, 'georgi.kantora-test.test');
  await expect(page.getByText(E.invalidEmail, { exact: true })).toBeVisible(); // К2
  const field = await page.getByLabel(E.email, { exact: true }).boundingBox();
  const msg = await page.getByText(E.invalidEmail, { exact: true }).boundingBox();
  expect(msg?.y ?? 0).toBeGreaterThanOrEqual((field?.y ?? 0) + (field?.height ?? 0) - 1); // К2: "под полето"
  await inviteOnScreen(page, georgi.email);
  await expect(page.getByText(E.alreadyMember(georgi.email))).toBeVisible(); // К2
  const token = await tokenFor(maria);
  const bad = await call(token, 'POST', `/workspaces/${maria.workspaceId}/invitations`, { email: 'georgi.kantora-test.test' });
  expect(bad.status).toBe(400); // К2: invalid email
  const member = await call(token, 'POST', `/workspaces/${maria.workspaceId}/invitations`, { email: georgi.email });
  expect(member.status).toBeGreaterThanOrEqual(400);
  expect(member.status).toBeLessThan(500);
  expect(errorOf(member).message).toBe(E.alreadyMember(georgi.email)); // К2
  expect(await invitationsFor(maria.workspaceId, georgi.email)).toHaveLength(0); // К2: "покана не се създава"
  expect(await invitationsFor(maria.workspaceId, 'georgi.kantora-test.test')).toHaveLength(0);
});

test('К3: the database keeps only the hash of the token; neither the invitation row nor its audit rows hold the token or the link', async ({ kantora }) => {
  const maria = await mariaOf(kantora);
  const inv = await invite(await tokenFor(maria), maria.workspaceId, { email: uniqueEmail('georgi', 'kantora-test.test') });
  const [row] = await query<{ json: string; tokenHash: string | null }>(
    'select row_to_json(i)::text as json, i.token_hash as "tokenHash" from app.invitations i where i.id = $1',
    [inv.id],
  );
  expect(row).toBeDefined();
  expect(row?.tokenHash ?? '').not.toBe(''); // К3: "само хешът на токена"
  expect(row?.tokenHash).not.toBe(inv.token);
  expect(row?.json).not.toContain(inv.token); // К3: "от базата линкът не може да се възстанови"
  expect(row?.json).not.toContain(inv.link);
  const audit = await query<{ changes: string }>(
    "select coalesce(changes::text, '') as changes from app.audit_log where table_name = 'invitations' and row_id = $1",
    [inv.id],
  );
  expect(audit.length).toBeGreaterThanOrEqual(1);
  for (const a of audit) expect(a.changes).not.toContain(inv.token); // К3: the audit is in the database too
});

test('К4: the link in a private window, a registration with the invited email, the confirmation and the login put the colleague in my workspace and make no new one', async ({ browser, kantora, mail }) => {
  const maria = await mariaOf(kantora);
  const email = uniqueEmail('georgi', 'kantora-test.test');
  const inv = await invite(await tokenFor(maria), maria.workspaceId, { email });
  const password = newPassword();
  const ctx = await browser.newContext(); // К4: "в частен прозорец"
  try {
    const page = await ctx.newPage();
    await page.goto(inv.link);
    const f = registrationForm(page);
    if (!(await f.name.isVisible())) await openRegistration(page);
    await f.name.fill(GEORGI);
    if (await f.email.isEditable()) await f.email.fill(email);
    await f.password.fill(password);
    await f.submit.click();
    await expect(page.getByText(R.sent(email))).toBeVisible();
    await confirmAndLogIn(page, await mail.confirmationLink(email), { email, password }); // К4: "потвърдя го и вляза"
    await expectWorkspaceInAvatarMenu(page, 'Кантора А'); // INV-109 К21 (in the menu of the avatar); К4: "в моята кантора"
  } finally {
    await ctx.close();
  }
  const [user] = await query<{ id: string }>('select id::text as id from auth.users where email = $1', [email]);
  const userId = user?.id ?? '';
  expect(await membershipsOf(userId)).toEqual([
    { workspaceId: maria.workspaceId, role: 'accountant', allCompanies: true, closedAt: null },
  ]); // К4
  expect(await workspacesCreatedBy(userId)).toBe(0); // К4: "нова кантора не се създава"
});

test('К5: the colleague sees Фирма А and Фирма Б and at once a company added later; all_companies = true and an accountant access to each, so writes pass', async ({ kantora }) => {
  const maria = await mariaOf(kantora);
  const mariaToken = await tokenFor(maria);
  const a = await createCompany(mariaToken, maria.workspaceId, FIRMA_A);
  const b = await createCompany(mariaToken, maria.workspaceId, FIRMA_B);
  const { georgi, georgiToken } = await georgiAccepted(maria);
  expect((await call(georgiToken, 'GET', `/companies/${a}`)).status).toBe(200); // К5: Фирма А
  expect((await call(georgiToken, 'GET', `/companies/${b}`)).status).toBe(200); // К5: Фирма Б
  const zh = await createCompany(mariaToken, maria.workspaceId, FIRMA_ZH);
  expect((await call(georgiToken, 'GET', `/companies/${zh}`)).status).toBe(200); // К5: "вижда веднага"
  const [m] = (await membershipsOf(georgi.userId)).filter((x) => x.workspaceId === maria.workspaceId);
  expect(m?.allCompanies).toBe(true); // К5: all_companies = true
  const access = (await accessOf(georgi.userId)).filter((x) => x.revokedAt === null);
  expect(access.map((x) => x.companyId).sort()).toEqual([a, b, zh].sort()); // К5: "до всяка фирма"
  for (const x of access) expect(x.role).toBe('accountant'); // К5: достъп `accountant`; ADR-004: unlocking a month needs only this
  for (const id of [a, b, zh]) expect(await writeCompany(georgiToken, id)).toBe(200); // К5: "минава всяка проверка за запис"
});

test('К6: the colleague has "Екип" and "Покани" like me and can invite', async ({ page, kantora }) => {
  const maria = await mariaOf(kantora);
  const { georgi, georgiToken } = await georgiAccepted(maria);
  expect((await call(georgiToken, 'GET', `/workspaces/${maria.workspaceId}/members`)).status).toBe(200); // К6: „Екип“
  const email = uniqueEmail('petar', 'kantora-test.test');
  const inv = await call(georgiToken, 'POST', `/workspaces/${maria.workspaceId}/invitations`, { email });
  expect(inv.status).toBe(201); // К6: "може да кани"
  expect(await invitationsFor(maria.workspaceId, email)).toHaveLength(1);
  await page.goto(web('/'));
  await logIn(page, georgi);
  await expectWorkspaceInAvatarMenu(page, 'Кантора А'); // INV-109 К21: in the menu of the avatar
  await openTeam(page);
  await expect(page.getByRole('button', { name: E.invite, exact: true }).first()).toBeVisible(); // К6
});

async function nothingChanged(maria: Kantora, person: Person, email: string, accepted: number): Promise<void> {
  const mine = (await membershipsOf(person.userId)).filter((m) => m.workspaceId === maria.workspaceId);
  expect(mine).toHaveLength(accepted);
  const rows = await invitationsFor(maria.workspaceId, email);
  expect(rows.filter((r) => r.acceptedAt !== null)).toHaveLength(accepted);
}

test('К7: a used link shows "Поканата вече е използвана" and nothing changes', async ({ page, kantora }) => {
  const maria = await mariaOf(kantora);
  const georgi = await personWithoutWorkspace(GEORGI, 'georgi');
  const inv = await invite(await tokenFor(maria), maria.workspaceId, { email: georgi.email });
  const georgiToken = await tokenFor(georgi);
  expect((await accept(georgiToken, inv.token)).status).toBeLessThan(300);
  const again = await accept(georgiToken, inv.token);
  expect(again.status).toBeGreaterThanOrEqual(400);
  expect(again.status).toBeLessThan(500);
  expect(errorOf(again).message).toBe(E.used); // К7
  await nothingChanged(maria, georgi, georgi.email, 1); // К7: "нищо не се сменя"
  await openInvitationAs(page, inv.link, georgi);
  await expect(page.getByText(E.used)).toBeVisible(); // К7
  await nothingChanged(maria, georgi, georgi.email, 1);
});

test('К7: a cancelled link shows "Поканата е отменена" and nothing changes', async ({ page, kantora }) => {
  const maria = await mariaOf(kantora);
  const georgi = await personWithoutWorkspace(GEORGI, 'georgi');
  const mariaToken = await tokenFor(maria);
  const inv = await invite(mariaToken, maria.workspaceId, { email: georgi.email });
  const del = await call(mariaToken, 'DELETE', `/workspaces/${maria.workspaceId}/invitations/${inv.id}`);
  expect(del.status).toBeLessThan(300);
  const pending = itemsOf(await call(mariaToken, 'GET', `/workspaces/${maria.workspaceId}/invitations`));
  expect(pending.map((i) => i['id'])).not.toContain(inv.id); // no longer under "чакащите покани"
  const r = await accept(await tokenFor(georgi), inv.token);
  expect(r.status).toBeGreaterThanOrEqual(400);
  expect(r.status).toBeLessThan(500);
  expect(errorOf(r).message).toBe(E.cancelled); // К7
  await nothingChanged(maria, georgi, georgi.email, 0); // К7: "нищо не се сменя"
  await openInvitationAs(page, inv.link, georgi);
  await expect(page.getByText(E.cancelled)).toBeVisible(); // К7
  await nothingChanged(maria, georgi, georgi.email, 0);
});

test('К7: an expired link (after 7 days) shows "Поканата е изтекла. Поискай нова." and nothing changes', { tag: '@clock' }, async ({ page, kantora, clock }) => {
  const maria = await mariaOf(kantora);
  const georgi = await personWithoutWorkspace(GEORGI, 'georgi');
  const inv = await invite(await tokenFor(maria), maria.workspaceId, { email: georgi.email });
  await clock.advance(7 * 24 * 3_600_000 + 60_000); // ADR-003 §3: "7 дни"; a minute past the end
  const r = await accept(await tokenFor(georgi), inv.token);
  expect(r.status).toBeGreaterThanOrEqual(400);
  expect(r.status).toBeLessThan(500);
  expect(errorOf(r).message).toBe(E.expired); // К7
  await nothingChanged(maria, georgi, georgi.email, 0); // К7: "нищо не се сменя"
  await openInvitationAs(page, inv.link, georgi);
  await expect(page.getByText(E.expired)).toBeVisible(); // К7
  await nothingChanged(maria, georgi, georgi.email, 0);
});

test('К8: opening the link logged in with another email shows "Поканата е за друг имейл" and nothing changes', async ({ page, kantora }) => {
  const maria = await mariaOf(kantora);
  const ivan = await ivanOf(kantora);
  const georgiEmail = uniqueEmail('georgi', 'kantora-test.test');
  const inv = await invite(await tokenFor(maria), maria.workspaceId, { email: georgiEmail });
  const r = await accept(await tokenFor(ivan), inv.token);
  expect(r.status).toBeGreaterThanOrEqual(400);
  expect(r.status).toBeLessThan(500);
  expect(errorOf(r).message).toBe(E.otherEmail); // К8
  await openInvitationAs(page, inv.link, ivan);
  await expect(page.getByText(E.otherEmail)).toBeVisible(); // К8
  expect(await membershipsOf(ivan.userId)).toEqual([
    { workspaceId: ivan.workspaceId, role: 'workspace_owner', allCompanies: true, closedAt: null },
  ]); // К8: "нищо не се сменя"
  expect((await invitationsFor(maria.workspaceId, georgiEmail)).filter((x) => x.acceptedAt !== null)).toHaveLength(0);
});

test('К9: an invitee with an empty own workspace accepts and joins mine; his workspace gets closed_at in the same transaction, is not shown and takes no invitations', async ({ kantora }) => {
  const maria = await mariaOf(kantora);
  const georgi = await kantora({ name: GEORGI, fullName: GEORGI, emailLocal: 'georgi', emailDomain: 'kantora-test.test' });
  const inv = await invite(await tokenFor(maria), maria.workspaceId, { email: georgi.email });
  const georgiToken = await tokenFor(georgi);
  const r = await accept(georgiToken, inv.token);
  expect(r.status, JSON.stringify(r.body)).toBeLessThan(300); // К9: "приема поканата"
  const ms = await membershipsOf(georgi.userId);
  expect(ms.find((m) => m.workspaceId === maria.workspaceId)).toMatchObject({ role: 'accountant', allCompanies: true, closedAt: null }); // К9: "влиза в моята"
  const own = ms.find((m) => m.workspaceId === georgi.workspaceId);
  const [closed] = await query<{ closedAt: string | null }>('select closed_at::text as "closedAt" from app.workspaces where id = $1', [georgi.workspaceId]);
  expect(closed?.closedAt ?? null).not.toBeNull(); // К9: `closed_at`
  expect(own === undefined || own.closedAt !== null).toBe(true);
  // К9: "в същата транзакция": the closing, the new membership and the used invitation carry one transaction id (xmin).
  const tx = await query<{ t: string }>(
    `select xmin::text as t from app.workspaces where id = $1
     union all select xmin::text from app.workspace_members where user_id = $2 and workspace_id = $3
     union all select xmin::text from app.invitations where id = $4`,
    [georgi.workspaceId, georgi.userId, maria.workspaceId, inv.id],
  );
  expect(tx).toHaveLength(3);
  expect(new Set(tx.map((x) => x.t)).size).toBe(1);
  const me = await call(georgiToken, 'GET', '/me');
  expect(me.status).toBe(200);
  const shown = ((me.body as { workspaces?: { id?: string }[] }).workspaces ?? []).map((w) => w.id);
  expect(shown).toEqual([maria.workspaceId]); // К9: "не се показва"
  const intoClosed = await call(georgiToken, 'POST', `/workspaces/${georgi.workspaceId}/invitations`, { email: uniqueEmail('petar', 'kantora-test.test') });
  expect(intoClosed.status).toBeGreaterThanOrEqual(400); // К9: "не приема покани"
  expect(intoClosed.status).toBeLessThan(500);
  const [n] = await query<{ n: number }>('select count(*)::int as n from app.invitations where workspace_id = $1', [georgi.workspaceId]);
  expect(n?.n).toBe(0);
});

test('К10: when the invitee\'s workspace has companies, accepting is refused with 409 ALREADY_IN_WORKSPACE and "В твоята кантора има фирми. …"; he stays in his workspace', async ({ page, kantora }) => {
  const maria = await mariaOf(kantora);
  const ivan = await ivanOf(kantora);
  const ivanToken = await tokenFor(ivan);
  await createCompany(ivanToken, ivan.workspaceId, FIRMA_V);
  const inv = await invite(await tokenFor(maria), maria.workspaceId, { email: ivan.email });
  const r = await accept(ivanToken, inv.token);
  expect(r.status).toBe(409); // К10
  expect(errorOf(r)).toEqual({ code: 'ALREADY_IN_WORKSPACE', message: E.hasCompanies }); // К10
  expect(await membershipsOf(ivan.userId)).toEqual([
    { workspaceId: ivan.workspaceId, role: 'workspace_owner', allCompanies: true, closedAt: null },
  ]); // К10: "той остава в своята кантора"
  expect((await invitationsFor(maria.workspaceId, ivan.email)).filter((x) => x.acceptedAt !== null)).toHaveLength(0);
  await openInvitationAs(page, inv.link, ivan); // staging step 6
  await expect(page.getByText(E.hasCompanies)).toBeVisible(); // К10
});

for (const [what, setUp] of [
  ['another member', async (ivan: Kantora) => void (await seedMember(ivan, 'Петър Тестов', 'petar'))],
  ['a pending invitation', async (ivan: Kantora) => void (await invite(await tokenFor(ivan), ivan.workspaceId, { email: uniqueEmail('petar', 'kantora-test.test') }))],
] as const) {
  test(`К11: when the invitee's workspace has no companies but ${what}, accepting is refused with 409 ALREADY_IN_WORKSPACE and "Вече работиш в друга кантора. …"`, async ({ kantora }) => {
    const maria = await mariaOf(kantora);
    const ivan = await ivanOf(kantora);
    await setUp(ivan);
    const inv = await invite(await tokenFor(maria), maria.workspaceId, { email: ivan.email });
    const r = await accept(await tokenFor(ivan), inv.token);
    expect(r.status).toBe(409); // К11
    expect(errorOf(r)).toEqual({ code: 'ALREADY_IN_WORKSPACE', message: E.otherWorkspace }); // К11
    expect(await membershipsOf(ivan.userId)).toEqual([
      { workspaceId: ivan.workspaceId, role: 'workspace_owner', allCompanies: true, closedAt: null },
    ]);
    expect((await invitationsFor(maria.workspaceId, ivan.email)).filter((x) => x.acceptedAt !== null)).toHaveLength(0);
  });
}

async function georgiBrowser(browser: Browser, georgi: Person): Promise<{ page: Page; close: () => Promise<void> }> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(web('/'));
  await logIn(page, georgi);
  await expectWorkspaceInAvatarMenu(page, 'Кантора А'); // INV-109 К21: in the menu of the avatar
  return { page, close: () => ctx.close() };
}

test('К12: removing the colleague after "Да премахна ли Георги Тестов от кантората? …" gives him 403 "Нямаш достъп до тази фирма" at his next action, and revoked_at on each access', async ({ page, browser, kantora }) => {
  const maria = await mariaOf(kantora);
  const mariaToken = await tokenFor(maria);
  const a = await createCompany(mariaToken, maria.workspaceId, FIRMA_A);
  const b = await createCompany(mariaToken, maria.workspaceId, FIRMA_B);
  const { georgi, georgiToken } = await georgiAccepted(maria);
  expect((await call(georgiToken, 'GET', `/companies/${a}`)).status).toBe(200);
  const g = await georgiBrowser(browser, georgi); // he is logged in before the removal
  try {
    await mariaInBrowser(page, maria);
    await openTeam(page);
    await rowOf(page, GEORGI).getByRole('button', { name: E.remove, exact: true }).click();
    await confirmRemoval(page, GEORGI); // К12
    await expect(rowOf(page, GEORGI)).toHaveCount(0);
    // К12: "при следващото си действие": the same login, no new token.
    for (const id of [a, b]) expect((await call(georgiToken, 'GET', `/companies/${id}`)).status).toBe(403);
    await g.page.goto(web(`/c/${a}`));
    await expect(g.page.getByText(E.noAccess)).toBeVisible(); // К12
  } finally {
    await g.close();
  }
  const access = await accessOf(georgi.userId);
  expect(access.map((x) => x.companyId).sort()).toEqual([a, b].sort());
  for (const x of access) expect(x.revokedAt).not.toBeNull(); // К12: `revoked_at` на всеки негов достъп
  expect((await membershipsOf(georgi.userId)).filter((m) => m.workspaceId === maria.workspaceId)).toHaveLength(0);
});

test('К13: on "Екип" the colleague has no "Премахни" next to me, the creator, and DELETE .../members/{my userId} gives 403', async ({ browser, kantora }) => {
  const maria = await mariaOf(kantora);
  const { georgi, georgiToken } = await georgiAccepted(maria);
  const g = await georgiBrowser(browser, georgi);
  try {
    await openTeam(g.page);
    const mine = rowOf(g.page, MARIA);
    await expect(mine.first()).toContainText(E.creator); // "Какво правим": „създал кантората“
    await expect(mine.getByRole('button', { name: E.remove, exact: true })).toHaveCount(0); // К13
  } finally {
    await g.close();
  }
  const r = await call(georgiToken, 'DELETE', `/workspaces/${maria.workspaceId}/members/${maria.userId}`);
  expect(r.status).toBe(403); // К13
  expect((await membershipsOf(maria.userId)).map((m) => m.workspaceId)).toEqual([maria.workspaceId]);
});

test('К14: the last member trying to leave gets 409 and stays a member', async ({ kantora }) => {
  const maria = await mariaOf(kantora);
  const r = await call(await tokenFor(maria), 'DELETE', `/workspaces/${maria.workspaceId}/members/${maria.userId}`);
  expect(r.status).toBe(409); // К14
  expect(await membershipsOf(maria.userId)).toEqual([
    { workspaceId: maria.workspaceId, role: 'workspace_owner', allCompanies: true, closedAt: null },
  ]); // К14: "той остава член"
});

test('К15: an owner of Фирма А (company_owner) invited through the api sees only Фирма А, read only: a write gives 403, Фирма Б gives 403, and he is not a member', async ({ kantora }) => {
  const maria = await mariaOf(kantora);
  const mariaToken = await tokenFor(maria);
  const a = await createCompany(mariaToken, maria.workspaceId, FIRMA_A);
  const b = await createCompany(mariaToken, maria.workspaceId, FIRMA_B);
  const owner = await personWithoutWorkspace('Петя Стоянова', 'petya', 'firma-a.test');
  const inv = await invite(mariaToken, maria.workspaceId, { email: owner.email, role: 'company_owner', companyId: a });
  const ownerToken = await tokenFor(owner);
  const r = await accept(ownerToken, inv.token);
  expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
  expect((await call(ownerToken, 'GET', `/companies/${a}`)).status).toBe(200); // К15: "вижда само Фирма А"
  expect(await writeCompany(ownerToken, a)).toBe(403); // К15: "запис дава 403"
  expect((await call(ownerToken, 'GET', `/companies/${b}`)).status).toBe(403); // К15: "Фирма Б дава 403"
  expect((await membershipsOf(owner.userId)).filter((m) => m.workspaceId === maria.workspaceId)).toHaveLength(0); // К15
  expect((await call(ownerToken, 'GET', `/workspaces/${maria.workspaceId}/members`)).status).toBe(403); // not a member
  expect((await accessOf(owner.userId)).map(({ companyId, role, revokedAt }) => ({ companyId, role, revokedAt }))).toEqual([
    { companyId: a, role: 'company_owner', revokedAt: null },
  ]); // ADR-004 "Покани": only company_access with role company_owner
});

test('К15: an owner of a company is invited only by an accountant of that company, in the workspace of the company: for a company of another workspace the answer is 403 and no invitation is made', async ({ kantora }) => {
  const maria = await mariaOf(kantora);
  const ivan = await ivanOf(kantora);
  const a = await createCompany(await tokenFor(maria), maria.workspaceId, FIRMA_A);
  const email = uniqueEmail('petya', 'firma-a.test');
  // ADR-004 "Достъпът е запис на ниво фирма": Иван is a member of Кантора Б and has no access to Фирма А of Кантора А.
  const r = await call(await tokenFor(ivan), 'POST', `/workspaces/${ivan.workspaceId}/invitations`, { email, role: 'company_owner', companyId: a });
  expect(r.status).toBe(403);
  expect(errorOf(r).message).toBe(E.noAccess);
  expect(await invitationsFor(ivan.workspaceId, email)).toHaveLength(0);
});

test('К12: the invitations a removed member made and nobody accepted are cancelled with him: their link shows "Поканата е отменена" and he cannot come back through it', async ({ kantora }) => {
  const maria = await mariaOf(kantora);
  const mariaToken = await tokenFor(maria);
  const { georgi, georgiToken } = await georgiAccepted(maria);
  // Георги invites a second email of his own before he is removed.
  const other = await personWithoutWorkspace(GEORGI, 'georgi.vtori');
  const inv = await invite(georgiToken, maria.workspaceId, { email: other.email });
  expect((await call(mariaToken, 'DELETE', `/workspaces/${maria.workspaceId}/members/${georgi.userId}`)).status).toBeLessThan(300);
  const pending = itemsOf(await call(mariaToken, 'GET', `/workspaces/${maria.workspaceId}/invitations`));
  expect(pending.map((i) => i['id'])).not.toContain(inv.id);
  const r = await accept(await tokenFor(other), inv.token);
  expect(r.status).toBe(409);
  expect(errorOf(r).message).toBe(E.cancelled);
  expect((await membershipsOf(other.userId)).filter((m) => m.workspaceId === maria.workspaceId)).toHaveLength(0);
});

interface Audit {
  at: string;
  actorUserId: string | null;
  action: string;
  changes: Record<string, unknown> | null;
}

function auditOf(table: string, rowId: string): Promise<Audit[]> {
  return query<Audit>(
    `select at::text as at, actor_user_id::text as "actorUserId", action, changes
       from app.audit_log where table_name = $1 and row_id = $2 order by at, id`,
    [table, rowId],
  );
}

test('К16: creating, accepting and cancelling an invitation, closing a workspace and removing a member have audit rows: who, when and what', async ({ kantora }) => {
  const maria = await mariaOf(kantora);
  const mariaToken = await tokenFor(maria);
  const a = await createCompany(mariaToken, maria.workspaceId, FIRMA_A);
  const georgi = await kantora({ name: GEORGI, fullName: GEORGI, emailLocal: 'georgi', emailDomain: 'kantora-test.test' });
  const inv = await invite(mariaToken, maria.workspaceId, { email: georgi.email });
  const cancelled = await invite(mariaToken, maria.workspaceId, { email: uniqueEmail('petar', 'kantora-test.test') });
  expect((await call(mariaToken, 'DELETE', `/workspaces/${maria.workspaceId}/invitations/${cancelled.id}`)).status).toBeLessThan(300);
  const georgiToken = await tokenFor(georgi);
  expect((await accept(georgiToken, inv.token)).status).toBeLessThan(300);
  const [membership] = await query<{ id: string }>(
    'select id::text as id from app.workspace_members where workspace_id = $1 and user_id = $2',
    [maria.workspaceId, georgi.userId],
  );
  const accessRows = await query<{ id: string }>(
    'select id::text as id from app.company_access where user_id = $1 and company_id = $2',
    [georgi.userId, a],
  );
  expect((await call(mariaToken, 'DELETE', `/workspaces/${maria.workspaceId}/members/${georgi.userId}`)).status).toBeLessThan(300);

  const when = (rows: Audit[]) => rows.every((x) => /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(x.at)); // "кога"
  const created = (await auditOf('invitations', inv.id)).filter((x) => x.action === 'insert');
  expect(created).toHaveLength(1); // К16: създаването
  expect(created[0]?.actorUserId).toBe(maria.userId); // "кой"
  const acceptedRows = (await auditOf('invitations', inv.id)).filter((x) => x.action === 'update' && x.actorUserId === georgi.userId);
  expect(acceptedRows.length).toBeGreaterThanOrEqual(1); // К16: приемането
  expect(acceptedRows.some((x) => x.changes !== null && 'accepted_at' in x.changes)).toBe(true); // "какво"
  const cancelRows = (await auditOf('invitations', cancelled.id)).filter((x) => x.action !== 'insert');
  expect(cancelRows.length).toBeGreaterThanOrEqual(1); // К16: отменянето
  expect(cancelRows.every((x) => x.actorUserId === maria.userId)).toBe(true);
  const closing = (await auditOf('workspaces', georgi.workspaceId)).filter((x) => x.action === 'update' && x.changes !== null && 'closed_at' in x.changes);
  expect(closing).toHaveLength(1); // К16: закриването на кантора
  expect(closing[0]?.actorUserId).toBe(georgi.userId);
  const removal = (await auditOf('workspace_members', membership?.id ?? '')).filter((x) => x.action !== 'insert');
  expect(removal.length).toBeGreaterThanOrEqual(1); // К16: премахването на член
  expect(removal.every((x) => x.actorUserId === maria.userId)).toBe(true);
  expect(accessRows.length).toBeGreaterThanOrEqual(1);
  for (const row of accessRows) {
    const revoked = (await auditOf('company_access', row.id)).filter((x) => x.changes !== null && 'revoked_at' in x.changes && x.action === 'update');
    expect(revoked).toHaveLength(1); // ADR-004: "отнемането попълва revoked_at; одитът пази кой и кога"
    expect(revoked[0]?.actorUserId).toBe(maria.userId);
  }
  expect(when([...created, ...acceptedRows, ...cancelRows, ...closing, ...removal])).toBe(true);
});

test('К17: a user of another workspace gets 403 on GET .../members and POST .../invitations of mine', async ({ kantora }) => {
  const maria = await mariaOf(kantora);
  const ivan = await ivanOf(kantora);
  const ivanToken = await tokenFor(ivan);
  expect((await call(await tokenFor(maria), 'GET', `/workspaces/${maria.workspaceId}/members`)).status).toBe(200); // the route exists
  expect((await call(ivanToken, 'GET', `/workspaces/${maria.workspaceId}/members`)).status).toBe(403); // К17
  const email = uniqueEmail('georgi', 'kantora-test.test');
  expect((await call(ivanToken, 'POST', `/workspaces/${maria.workspaceId}/invitations`, { email })).status).toBe(403); // К17
  expect(await invitationsFor(maria.workspaceId, email)).toHaveLength(0);
});
