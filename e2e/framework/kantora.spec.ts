// INV-94 К8: a fresh workspace for a scenario: a user in Auth with a confirmed email, the workspace and the membership
// with role workspace_owner, made-up data and an email on `.test`, different for every scenario and run; two
// scenarios at the same time do not see each other's data.
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { asUser, query } from '../support/db';
import { getAuthUser } from '../support/kantora';

test.skip(!isLocal, 'local stack only');

test('К8: a fresh workspace has a confirmed Auth user, the workspace and a workspace_owner membership', async ({ kantora, page }) => {
  const k = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  expect(k.email).toMatch(/^maria\.[a-z0-9]+@kantora-a\.test$/); // К8: "имейл на .test"; doc: maria.r123@kantora-a.test
  const user = await getAuthUser(k.userId);
  expect(user.email).toBe(k.email);
  expect(user.email_confirmed_at ?? user.confirmed_at).toBeTruthy(); // К8: "с потвърден имейл"
  const rows = await query<{ name: string; role: string; user_id: string }>(
    `select w.name, m.role, m.user_id::text as user_id
       from app.workspaces w join app.workspace_members m on m.workspace_id = w.id
      where w.id = $1`,
    [k.workspaceId],
  );
  expect(rows).toEqual([{ name: 'Кантора А', role: 'workspace_owner', user_id: k.userId }]); // К8: "кантора и членство с роля workspace_owner"
  // The account really logs in (a confirmed email lets it in).
  await page.goto(web('/'));
  await logIn(page, k);
  await expect(loggedIn(page)).toBeVisible(); // INV-100 К2: "Изход" is in the avatar menu
});

test('К8: two workspaces made at the same time differ and do not see each other', async ({ kantora }) => {
  const [a, b] = await Promise.all([
    kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' }),
    kantora({ name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' }),
  ]);
  expect(a.email).not.toBe(b.email); // К8: "различни за всеки сценарий"
  expect(a.userId).not.toBe(b.userId);
  expect(a.workspaceId).not.toBe(b.workspaceId);
  // К8: "не виждат данните си": as the api sees them (app_api under RLS, app.user_id of each).
  const seenByA = await asUser<{ id: string }>(a.userId, 'select id::text as id from app.workspaces');
  const seenByB = await asUser<{ id: string }>(b.userId, 'select id::text as id from app.workspaces');
  expect(seenByA.map((r) => r.id)).toEqual([a.workspaceId]);
  expect(seenByB.map((r) => r.id)).toEqual([b.workspaceId]);
  const membersSeenByA = await asUser<{ user_id: string }>(a.userId, 'select user_id::text as user_id from app.workspace_members');
  expect(membersSeenByA.map((r) => r.user_id)).toEqual([a.userId]);
});

test('К8: the same request twice gives two different accounts (another scenario, another run)', async ({ kantora }) => {
  const one = await kantora({ name: 'Тестова кантора' });
  const two = await kantora({ name: 'Тестова кантора' });
  expect(one.email).not.toBe(two.email); // К8: "различни за всеки сценарий и прогон"
  expect(one.email.endsWith('.test')).toBe(true);
  expect(two.email.endsWith('.test')).toBe(true);
  expect(one.password).not.toBe(two.password);
});
