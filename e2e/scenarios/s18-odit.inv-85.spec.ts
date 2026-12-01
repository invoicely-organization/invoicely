// S-18 Одитът пази ключовите действия, step 5 (INV-85 К16, К18): its own file, as the doc says for the steps of a later
// task. Not @smoke: the audit is read from the database of the local stack. Data: Мария with her workspace (the seed
// instead of the registration of step 1, which s18-odit.spec.ts covers).
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { uniqueEmail } from '../support/kantora';
import { R, topBar } from '../support/registration';
import { E, inviteOnScreen, MARIA, openDialog, openTeam, rowOf } from '../support/team';
import { query } from '../support/db';

test.skip(!isLocal, 'local stack only: the audit is read from the database');

test('S-18 стъпка 5 (INV-85): Мария кани колега и отменя поканата: редове за създаването и за отменянето', async ({ page, kantora, audit }) => {
  const maria = await kantora({ name: MARIA, fullName: MARIA, emailLocal: 'maria', emailDomain: 'kantora-test.test' });
  const email = uniqueEmail('georgi', 'kantora-test.test');

  await test.step('5. Кани колега и отменя поканата: редове за създаването и за отменянето на поканата', async () => {
    await page.goto(web('/'));
    await logIn(page, maria);
    await expect(topBar(page)).toContainText(R.workspaceOf(MARIA));
    await openTeam(page);
    await inviteOnScreen(page, email);
    await expect(page.getByRole('button', { name: E.copyLink, exact: true })).toBeVisible();
    await page.reload();
    await rowOf(page, email).getByRole('button', { name: E.cancel, exact: true }).click(); // "Какво правим": „Отмени“
    const dialog = openDialog(page);
    if (await dialog.isVisible()) await dialog.getByRole('button').filter({ hasNotText: 'Откажи' }).last().click();
    await expect(rowOf(page, email)).toHaveCount(0);

    const [inv] = await query<{ id: string }>(
      'select id::text as id from app.invitations where workspace_id = $1 and lower(email) = lower($2)',
      [maria.workspaceId, email],
    );
    expect(inv).toBeDefined();
    const rows = (await audit.rows(maria.workspaceId)).filter((r) => r.tableName === 'invitations' && r.rowId === inv?.id);
    expect(rows.filter((r) => r.action === 'insert')).toHaveLength(1); // S-18 step 5: the creation
    expect(rows.filter((r) => r.action !== 'insert').length).toBeGreaterThanOrEqual(1); // S-18 step 5: the cancelling
    for (const r of rows) {
      expect(r.actorUserId).toBe(maria.userId); // step 8: "с Мария като автор"
      expect(r.workspaceId).toBe(maria.workspaceId); // "с нейната кантора"
      expect(r.at).toMatch(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/); // "с часа на действието"
    }
  });
});
