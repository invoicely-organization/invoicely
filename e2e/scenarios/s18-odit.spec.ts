// S-18 Одитът пази ключовите действия (doc "Регресионни сценарии (E2E)"; INV-80 К16): steps 1, 2 and 8 of INV-80.
// Steps 3–7 come with INV-82, INV-92, INV-85, INV-89 and INV-87, each in its own file (s18-odit.inv-NN.spec.ts).
// Not @smoke: the audit is read from the database of the local stack. Data: no account, Мария registers.
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { newPassword, uniqueEmail } from '../support/kantora';
import { query } from '../support/db';
import {
  expectWorkspaceInAvatarMenu, MARIA_NAME, NEW_WORKSPACE_NAME, openRegistration, openWorkspaceScreen, R, register, workspacesOf,
} from '../support/registration';

test.skip(!isLocal, 'local stack only: the audit is read from the database');

test('S-18 Одитът пази ключовите действия', async ({ page, mail, audit }) => {
  const email = uniqueEmail('maria', 'kantora-test.test');
  const password = newPassword();
  let userId = '';
  let workspaceId = '';

  await test.step('1. Мария се регистрира, потвърждава имейла и влиза: създаването на кантората, на членството ѝ и един ред login', async () => {
    await page.goto(web('/'));
    await openRegistration(page);
    await register(page, MARIA_NAME, email, password);
    await expect(page.getByText(R.sent(email))).toBeVisible(); // INV-80 К1
    await page.goto(await mail.confirmationLink(email)).catch(() => undefined);
    await page.goto(web('/'));
    if ((await loggedIn(page).count()) === 0) await logIn(page, { email, password });
    await expectWorkspaceInAvatarMenu(page, MARIA_NAME); // INV-109 К21 (in the menu of the avatar); INV-80 К4

    const users = await query<{ id: string }>('select id::text as id from app.users where email = $1', [email]);
    expect(users).toHaveLength(1);
    userId = users[0]?.id ?? '';
    const ws = await workspacesOf(userId);
    expect(ws).toHaveLength(1);
    workspaceId = ws[0]?.id ?? '';

    const rows = await audit.rows(workspaceId);
    const created = rows.filter((r) => r.tableName === 'workspaces' && r.action === 'insert' && r.rowId === workspaceId);
    expect(created).toHaveLength(1); // S-18 step 1 (INV-80 К14): the creation of the workspace
    expect((created[0]?.changes as Record<string, unknown>)['name']).toBe(MARIA_NAME); // К14: the new name
    const membership = rows.filter((r) => r.tableName === 'workspace_members' && r.action === 'insert');
    expect(membership).toHaveLength(1); // S-18 step 1: the creation of her membership
    await expect
      .poll(async () => (await audit.rows(workspaceId)).filter((r) => r.action === 'event' && r.eventKind === 'login').length, { timeout: 15_000 })
      .toBe(1); // S-18 step 1 (INV-76 К16): one login row
  });

  await test.step('2. Сменя името на „Счетоводна кантора Тест“: ред със старото и новото име', async () => {
    await openWorkspaceScreen(page);
    await page.getByLabel(R.workspaceName, { exact: true }).fill(NEW_WORKSPACE_NAME);
    await page.getByRole('button', { name: R.save, exact: true }).click();
    await expectWorkspaceInAvatarMenu(page, NEW_WORKSPACE_NAME); // INV-109 К21 (in the menu of the avatar); INV-80 К10
    const renames = (await audit.rows(workspaceId)).filter(
      (r) => r.tableName === 'workspaces' && r.action === 'update' && r.rowId === workspaceId,
    );
    expect(renames).toHaveLength(1); // S-18 step 2 (INV-80 К14)
    expect((renames[0]?.changes as Record<string, unknown>)['name']).toEqual([MARIA_NAME, NEW_WORKSPACE_NAME]); // old, new
  });

  await test.step('8. Всички редове: с Мария като автор, с нейната кантора и с часа на действието; без редове на други кантори', async () => {
    const rows = await audit.rows(workspaceId);
    expect(rows.length).toBeGreaterThanOrEqual(4);
    for (const r of rows) {
      expect(r.actorUserId).toBe(userId); // S-18 step 8: "с Мария като автор"
      expect(r.workspaceId === workspaceId || r.workspaceId === null).toBe(true); // "с нейната кантора"; login has none (INV-76)
      expect(r.at).toMatch(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/); // "с часа на действието"
    }
  });
});
