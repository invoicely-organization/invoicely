// INV-80 "Регистрацията създава кантора": one test per criterion against the local stack (real Supabase Auth with
// email confirmations, the local mailbox instead of a real letter, the api and the database). The screens alone, with
// Auth and the api faked, are in apps/web/src/app/registration.test.tsx; the regression scenarios are S-02 and S-18.
//
// Contract these tests assume (say so in the PR if it differs, and the test author decides):
// - the registration sends the name in the user's metadata as `full_name` (as e2e/support/kantora.ts `signUp`, INV-94);
// - the workspace, its owner membership and the user row are created in one transaction at the latest by the first
//   GET /api/v1/me after the confirmation (Agent notes: "например от GET /me");
// - GET /api/v1/me -> { id, email, fullName, workspaces: [{ id, name, role }] } (ADR-002 §9);
// - GET /api/v1/workspaces/{id} -> { id, name, version, ... }; PATCH with { name, version } (ADR-002 §8, §9).
import { expect, loggedIn, logIn, logOut, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { query } from '../support/db';
import { getAuthUser, newPassword, signUp, uniqueEmail } from '../support/kantora';
import { sofia } from '../support/clock';
import { toDashboard } from '../support/companies';
import {
  accessToken, api, expectWorkspaceInAvatarMenu, MARIA_NAME, NEW_WORKSPACE_NAME, openRegistration, openWorkspaceScreen, R, register, registrationForm, workspacesOf,
} from '../support/registration';
import type { Page } from '@playwright/test';

test.skip(!isLocal, 'local stack only');

interface Registered {
  userId: string;
  email: string;
  password: string;
}

// Registered through Supabase Auth and confirmed through the link of the letter in the local mailbox; no request to
// the api yet.
async function registeredAndConfirmed(confirmationLink: (email: string) => Promise<string>): Promise<Registered> {
  const email = uniqueEmail('maria', 'kantora-test.test');
  const password = newPassword();
  const user = await signUp(email, password, MARIA_NAME);
  const link = await confirmationLink(email);
  await fetch(link, { redirect: 'manual' });
  await expect.poll(async () => (await getAuthUser(user.id)).email_confirmed_at ?? null, { timeout: 15_000 }).not.toBeNull();
  return { userId: user.id, email, password };
}

async function counts(userId: string) {
  const [row] = await query<{ users: number; members: number; workspaces: number }>(
    `select (select count(*)::int from app.users where id = $1) as users,
            (select count(*)::int from app.workspace_members where user_id = $1) as members,
            (select count(distinct workspace_id)::int from app.workspace_members where user_id = $1) as workspaces`,
    [userId],
  );
  return row;
}

async function uiRegistration(page: Page): Promise<void> {
  await page.goto(web('/'));
  await openRegistration(page);
}

test('К1: "Регистрация" with "Мария Тестова", a new email and an 8+ character password shows "Пратихме ти писмо на {имейл}. Потвърди имейла и влез."', async ({ page }) => {
  const email = uniqueEmail('maria', 'kantora-test.test');
  await uiRegistration(page);
  await register(page, MARIA_NAME, email, newPassword());
  await expect(page.getByText(R.sent(email))).toBeVisible(); // К1
  const users = await query<{ email_confirmed_at: string | null }>('select email_confirmed_at::text from auth.users where email = $1', [email]);
  expect(users).toHaveLength(1); // the account is in Supabase Auth, not confirmed yet
  expect(users[0]?.email_confirmed_at ?? null).toBeNull();
});

test('К2: empty fields, an email without "@" and a password under 8 characters show "Задължително поле", "Невалиден имейл" and "Поне 8 знака", and nothing is sent', async ({ page }) => {
  let signups = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/auth/v1/signup')) signups += 1;
  });
  await uiRegistration(page);
  const f = registrationForm(page);
  await f.submit.click();
  await expect(page.getByText(R.required, { exact: true })).toHaveCount(3); // К2: under each of the three empty fields
  await register(page, MARIA_NAME, 'maria.kantora-test.test', newPassword());
  await expect(page.getByText(R.invalidEmail, { exact: true })).toBeVisible(); // К2
  await register(page, MARIA_NAME, uniqueEmail('maria', 'kantora-test.test'), 'Lipa-26');
  await expect(page.getByText(R.min8, { exact: true })).toBeVisible(); // К2
  await page.waitForTimeout(500);
  expect(signups).toBe(0); // К2: "нищо не се праща"
});

test('К3: a login before the email is confirmed shows "Първо потвърди имейла си. Пратихме ти писмо." and does not log in', async ({ page }) => {
  const email = uniqueEmail('maria', 'kantora-test.test');
  const password = newPassword();
  await signUp(email, password, MARIA_NAME); // registered, the letter not opened
  await page.goto(web('/'));
  await logIn(page, { email, password });
  await expect(page.getByText(R.confirmFirst)).toBeVisible(); // К3
  await expect(loggedIn(page)).toHaveCount(0); // К3: "не влизам"
});

// INV-211 К3, К8: the login of a workspace without companies opens on "Добави първата си фирма"; "Към таблото" leads to
// the dashboard with "Още нямаш фирми".
test('К4: after the confirmation and the login the top bar shows "Кантора: Мария Тестова"; after "Към таблото" below it "Още нямаш фирми"', async ({ page, mail }) => {
  const m = await registeredAndConfirmed(mail.confirmationLink);
  await page.goto(web('/'));
  await logIn(page, m);
  await expectWorkspaceInAvatarMenu(page, MARIA_NAME); // INV-109 К21 (in the menu of the avatar); К4
  await toDashboard(page); // INV-211 К8
  await expect(page.getByText(R.noCompanies)).toBeVisible(); // К4
});

test('К5: one user, one workspace "Мария Тестова" and one workspace_owner membership with all_companies = true, made in one transaction', async ({ mail }) => {
  const m = await registeredAndConfirmed(mail.confirmationLink);
  const token = await accessToken(m.email, m.password);
  expect((await api(token, 'GET', '/me')).status).toBe(200);
  expect(await counts(m.userId)).toEqual({ users: 1, members: 1, workspaces: 1 }); // К5: "един потребител, една кантора, едно членство"
  const [ws] = await workspacesOf(m.userId);
  expect(ws?.name).toBe('Мария Тестова'); // К5
  expect(ws?.role).toBe('workspace_owner'); // К5
  expect(ws?.allCompanies).toBe(true); // К5: all_companies = true
  // К5: "създадени в една транзакция": the three rows carry the id of the same transaction (xmin).
  const tx = await query<{ t: string }>(
    `select xmin::text as t from app.users where id = $1
     union all select xmin::text from app.workspaces where id = $2
     union all select xmin::text from app.workspace_members where user_id = $1 and workspace_id = $2`,
    [m.userId, ws?.id],
  );
  expect(tx).toHaveLength(3);
  expect(new Set(tx.map((r) => r.t)).size).toBe(1);
});

test('К6: after "Изход" and a new login it is the same workspace and no new one is created', async ({ page, mail }) => {
  const m = await registeredAndConfirmed(mail.confirmationLink);
  await page.goto(web('/'));
  await logIn(page, m);
  await expectWorkspaceInAvatarMenu(page, MARIA_NAME); // INV-109 К21: in the menu of the avatar
  const before = await workspacesOf(m.userId);
  expect(before).toHaveLength(1);
  await logOut(page);
  await logIn(page, m);
  await expectWorkspaceInAvatarMenu(page, MARIA_NAME); // INV-109 К21 (in the menu of the avatar); К6: "същата кантора"
  const after = await workspacesOf(m.userId);
  expect(after.map((w) => w.id)).toEqual(before.map((w) => w.id)); // К6: "нова не се създава"
  expect((await counts(m.userId))?.workspaces).toBe(1);
});

test('К7: the request that creates the workspace coming twice in parallel and once more after gives one workspace and one membership', async ({ mail }) => {
  const m = await registeredAndConfirmed(mail.confirmationLink);
  const token = await accessToken(m.email, m.password);
  const [a, b] = await Promise.all([api(token, 'GET', '/me'), api(token, 'GET', '/me')]); // К7: "две паралелни"
  const c = await api(token, 'GET', '/me'); // К7: "повтор след прекъсната връзка"
  for (const r of [a, b, c]) expect(r.status).toBe(200);
  expect(await counts(m.userId)).toEqual({ users: 1, members: 1, workspaces: 1 }); // К7: "кантората и членството са по едно"
  const ids = [a, b, c].map((r) => (r.body as { workspaces?: { id?: string }[] }).workspaces?.[0]?.id);
  expect(new Set(ids).size).toBe(1);
});

test('К8: a registration with an email that already has an account shows the same "Пратихме ти писмо…" and makes no second account and no second workspace', async ({ page, mail }) => {
  const m = await registeredAndConfirmed(mail.confirmationLink);
  const token = await accessToken(m.email, m.password);
  expect((await api(token, 'GET', '/me')).status).toBe(200); // the first workspace exists
  await uiRegistration(page);
  await register(page, MARIA_NAME, m.email, newPassword());
  await expect(page.getByText(R.sent(m.email))).toBeVisible(); // К8: "виждам същото"
  const authUsers = await query<{ n: number }>('select count(*)::int as n from auth.users where email = $1', [m.email]);
  expect(authUsers[0]?.n).toBe(1); // К8: "втори акаунт не се създава"
  const again = await accessToken(m.email, m.password); // the old password still logs in
  expect((await api(again, 'GET', '/me')).status).toBe(200);
  expect(await counts(m.userId)).toEqual({ users: 1, members: 1, workspaces: 1 }); // К8: "втора кантора не се създава"
});

test('К9: GET /me after login has the user, the workspace (one in v1) and the role workspace_owner in it', async ({ mail }) => {
  const m = await registeredAndConfirmed(mail.confirmationLink);
  const token = await accessToken(m.email, m.password);
  const r = await api(token, 'GET', '/me');
  expect(r.status).toBe(200);
  const body = r.body as { id?: string; email?: string; workspaces?: { id?: string; name?: string; role?: string }[] };
  expect(body.id).toBe(m.userId); // К9: "потребителя"
  expect(body.email).toBe(m.email);
  expect(body.workspaces).toHaveLength(1); // К9: "канторите му (във v1 една)"
  const [ws] = await workspacesOf(m.userId);
  expect(body.workspaces?.[0]).toMatchObject({ id: ws?.id, name: 'Мария Тестова', role: 'workspace_owner' }); // К9
});

test('К10: renaming the workspace to "Счетоводна кантора Тест" shows the new name in the top bar, also after a reload', async ({ page, kantora }) => {
  const k = await kantora({ name: MARIA_NAME, fullName: MARIA_NAME, emailLocal: 'maria', emailDomain: 'kantora-test.test' });
  await page.goto(web('/'));
  await logIn(page, k);
  await openWorkspaceScreen(page);
  await page.getByLabel(R.workspaceName, { exact: true }).fill(NEW_WORKSPACE_NAME);
  await page.getByRole('button', { name: R.save, exact: true }).click();
  await expectWorkspaceInAvatarMenu(page, NEW_WORKSPACE_NAME); // INV-109 К21 (in the menu of the avatar); К10
  await page.reload();
  await expectWorkspaceInAvatarMenu(page, NEW_WORKSPACE_NAME); // INV-109 К21 (in the menu of the avatar); К10: "и след презареждане"
  expect((await workspacesOf(k.userId))[0]?.name).toBe(NEW_WORKSPACE_NAME);
});

test('К11: an empty name or a name over 200 characters shows "Задължително поле" or "До 200 знака" and the name does not change', async ({ page, kantora }) => {
  const k = await kantora({ name: MARIA_NAME, fullName: MARIA_NAME, emailLocal: 'maria', emailDomain: 'kantora-test.test' });
  await page.goto(web('/'));
  await logIn(page, k);
  await openWorkspaceScreen(page);
  const nameField = page.getByLabel(R.workspaceName, { exact: true });
  const save = page.getByRole('button', { name: R.save, exact: true });
  await nameField.fill('');
  await save.click();
  await expect(page.getByText(R.required, { exact: true })).toBeVisible(); // К11
  await nameField.fill('Счетоводна кантора Тест '.repeat(9).slice(0, 201)); // 201 characters
  await save.click();
  await expect(page.getByText(R.max200, { exact: true })).toBeVisible(); // К11
  expect((await workspacesOf(k.userId))[0]?.name).toBe(MARIA_NAME); // К11: "името не се сменя"
  // The api refuses them too (the table: "задължително", "до 200 знака").
  const token = await accessToken(k.email, k.password);
  for (const name of ['', 'Х'.repeat(201)]) {
    const r = await api(token, 'PATCH', `/workspaces/${k.workspaceId}`, { name, version: 1 });
    expect(r.status).toBe(400);
  }
  expect((await workspacesOf(k.userId))[0]?.name).toBe(MARIA_NAME);
});

test('К12: a save over a name changed in another tab gets 409 VERSION_CONFLICT, shows "Кантората е променена от Мария Тестова в 14:05. Твоите промени не са записани." and keeps the other name', { tag: '@clock' }, async ({ page, browser, kantora, clock }) => {
  const OTHER_NAME = 'Кантора Тестова и партньори';
  const k = await kantora({ name: MARIA_NAME, fullName: MARIA_NAME, emailLocal: 'maria', emailDomain: 'kantora-test.test' });
  await page.goto(web('/'));
  await logIn(page, k);
  await openWorkspaceScreen(page); // tab A sees version 1

  await clock.set(sofia('2026-11-30T14:05')); // К12: the other change is at 14:05
  const other = await browser.newContext();
  try {
    const tabB = await other.newPage();
    await tabB.goto(web('/'));
    await logIn(tabB, k);
    await openWorkspaceScreen(tabB);
    await tabB.getByLabel(R.workspaceName, { exact: true }).fill(OTHER_NAME);
    await tabB.getByRole('button', { name: R.save, exact: true }).click();
    await expectWorkspaceInAvatarMenu(tabB, OTHER_NAME); // INV-109 К21: in the menu of the avatar
  } finally {
    await other.close();
  }

  const patch = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes(`/workspaces/${k.workspaceId}`));
  await page.getByLabel(R.workspaceName, { exact: true }).fill(NEW_WORKSPACE_NAME);
  await page.getByRole('button', { name: R.save, exact: true }).click();
  const res = await patch;
  expect(res.status()).toBe(409); // К12
  expect(((await res.json()) as { error?: { code?: string } }).error?.code).toBe('VERSION_CONFLICT'); // К12
  await expect(page.getByText('Кантората е променена от Мария Тестова в 14:05. Твоите промени не са записани.')).toBeVisible(); // К12
  expect((await workspacesOf(k.userId))[0]?.name).toBe(OTHER_NAME); // К12: "другото име не се губи"
});

test('К13: a user of another workspace gets 403 on GET and PATCH /workspaces/{workspaceId} of mine and nothing changes', async ({ kantora }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: MARIA_NAME, emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const ivan = await kantora({ name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' });
  const own = await api(await accessToken(maria.email, maria.password), 'GET', `/workspaces/${maria.workspaceId}`);
  expect(own.status).toBe(200); // the route exists for the member
  const token = await accessToken(ivan.email, ivan.password);
  expect((await api(token, 'GET', `/workspaces/${maria.workspaceId}`)).status).toBe(403); // К13
  expect((await api(token, 'PATCH', `/workspaces/${maria.workspaceId}`, { name: 'Чужда кантора', version: 1 })).status).toBe(403); // К13
  const [ws] = await workspacesOf(maria.userId);
  expect(ws?.name).toBe('Кантора А'); // К13: "нищо не се сменя"
  expect(ws?.version).toBe(1);
});

test('К14: the creation of the workspace and every rename are in the audit: who, when, the old and the new name', async ({ mail, audit }) => {
  const m = await registeredAndConfirmed(mail.confirmationLink);
  const token = await accessToken(m.email, m.password);
  expect((await api(token, 'GET', '/me')).status).toBe(200);
  const [ws] = await workspacesOf(m.userId);
  const id = ws?.id ?? '';
  const renameTo = async (name: string) => {
    const current = await api(token, 'GET', `/workspaces/${id}`);
    const version = (current.body as { version?: number }).version;
    expect((await api(token, 'PATCH', `/workspaces/${id}`, { name, version })).status).toBe(200);
  };
  await renameTo(NEW_WORKSPACE_NAME);
  await renameTo('Кантора Тестова и партньори');

  const rows = (await audit.rows(id)).filter((r) => r.tableName === 'workspaces' && r.rowId === id);
  const created = rows.filter((r) => r.action === 'insert');
  expect(created).toHaveLength(1); // К14: "създаването на кантората"
  expect(created[0]?.actorUserId).toBe(m.userId); // К14: "кой"
  expect(created[0]?.at).toMatch(/^\d{4}-\d{2}-\d{2}/); // К14: "кога"
  expect((created[0]?.changes as Record<string, unknown>)['name']).toBe('Мария Тестова'); // К14: the new name
  const renames = rows.filter((r) => r.action === 'update');
  expect(renames.map((r) => (r.changes as Record<string, unknown>)['name'])).toEqual([
    ['Мария Тестова', 'Счетоводна кантора Тест'], // К14: "старото и новото име"
    ['Счетоводна кантора Тест', 'Кантора Тестова и партньори'],
  ]);
  for (const r of renames) {
    expect(r.actorUserId).toBe(m.userId); // К14: "кой"
    expect(r.at).toMatch(/^\d{4}-\d{2}-\d{2}/); // К14: "кога"
  }
});

test('К15: the test account of INV-68 sees "Кантора: Тестова кантора" in the top bar', async ({ page, account }) => {
  // Locally `account` is the seed "Тестова кантора" (INV-94 К8); on staging it is the test account (step 5, by hand).
  await page.goto(web('/'));
  await logIn(page, account);
  await expectWorkspaceInAvatarMenu(page, 'Тестова кантора'); // INV-109 К21 (in the menu of the avatar); К15
});
