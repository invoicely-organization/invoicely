// INV-94 К12: the audit rows of a scenario's own workspace, from the database of the local stack, without the rows of
// other workspaces. Example of К12: after a login there is one `login` row with the user (INV-76 К16).
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';

test.skip(!isLocal, 'local stack only');

test('К12: after a login the workspace has one login row with its user, and none of another workspace', async ({ kantora, audit, browser }) => {
  const a = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const b = await kantora({ name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' });

  for (const k of [a, b]) {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(web('/'));
      await logIn(page, k);
      await expect(loggedIn(page)).toBeVisible(); // INV-100 К2: "Изход" is in the avatar menu
    } finally {
      await context.close();
    }
  }

  const loginsOfA = async () => (await audit.rows(a.workspaceId)).filter((r) => r.action === 'event' && r.eventKind === 'login');
  await expect.poll(async () => (await loginsOfA()).length, { timeout: 15_000 }).toBe(1); // К12: "един ред login"
  const [login] = await loginsOfA();
  expect(login?.actorUserId).toBe(a.userId); // К12: "с потребителя"

  const rowsOfA = await audit.rows(a.workspaceId);
  expect(rowsOfA.length).toBeGreaterThan(0);
  for (const r of rowsOfA) {
    expect(r.workspaceId === null || r.workspaceId === a.workspaceId).toBe(true); // К12: "без редовете на другите кантори"
    expect(r.workspaceId).not.toBe(b.workspaceId);
    expect(r.actorUserId).not.toBe(b.userId);
  }
  // B's own login is in B's rows, not in A's.
  const loginsOfB = (await audit.rows(b.workspaceId)).filter((r) => r.action === 'event' && r.eventKind === 'login');
  expect(loginsOfB.map((r) => r.actorUserId)).toEqual([b.userId]);
});
