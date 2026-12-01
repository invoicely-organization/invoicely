// S-18 Одитът пази ключовите действия, step 7 (INV-87 К13, К14): its own file, as the doc says for the steps of a later
// task. Not @smoke: the audit is read from the database of the local stack. Data: Мария with her workspace and a
// company (the seed instead of the registration and the company of steps 1 and 3, which s18-odit.spec.ts and
// s18-odit.inv-82.spec.ts cover); seed "Кантора Б" with Иван Тестов.
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { createCompany, FIRMA_A } from '../support/companies';
import { accessToken } from '../support/registration';
import { moveLink, PEOPLE, sendRequest, T, toast, transferEvents, transfersOf } from '../support/transfers';

test.skip(!isLocal, 'local stack only: the audit is read from the database');

test('S-18 стъпка 7 (INV-87): Мария иска преместване към Иван от Кантора Б и отменя заявката: редове за заявката и за отменянето, с фирмата и двете кантори', async ({ page, kantora, audit }) => {
  const maria = await kantora({ name: PEOPLE.maria, fullName: PEOPLE.maria, emailLocal: 'maria', emailDomain: 'kantora-test.test' });
  const firma = await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, FIRMA_A);
  const ivan = await kantora({ name: 'Кантора Б', fullName: PEOPLE.ivan, emailLocal: 'ivan', emailDomain: 'kantora-b.test' });

  await test.step('7. Иска преместване на фирмата към Иван от Кантора Б и отменя заявката: редове за заявката и за отменянето, с фирмата и двете кантори', async () => {
    await page.goto(web('/'));
    await logIn(page, maria);
    await expect(page.getByText('Фирма А ЕООД').first()).toBeVisible();
    await page.goto(web(`/c/${firma}`));
    await sendRequest(page, ivan.email);
    await expect(page.getByText(T.waiting(ivan.email), { exact: true })).toBeVisible();
    await page.getByRole('button', { name: T.cancel, exact: true }).click();
    await expect(toast(page, T.cancelled)).toBeVisible();
    await expect(moveLink(page).first()).toBeVisible();

    const [transfer] = await transfersOf(firma);
    expect(transfer?.status).toBe('cancelled');
    const events = await transferEvents(firma);
    expect(events.map((e) => e.eventKind)).toEqual(['company_transfer.requested', 'company_transfer.cancelled']); // step 7
    for (const e of events) {
      expect(e.changes['transferId']).toBe(transfer?.id);
      expect(e.changes['companyId']).toBe(firma); // "с фирмата"
      expect(e.changes['fromWorkspaceId']).toBe(maria.workspaceId); // "и двете кантори"
      expect(e.changes['toWorkspaceId']).toBe(ivan.workspaceId);
    }
    // The row of the request and the row of its cancelling (the trigger), in her workspace.
    const rows = (await audit.rows(maria.workspaceId)).filter((r) => r.tableName === 'company_transfers' && r.rowId === transfer?.id);
    expect(rows.filter((r) => r.action === 'insert')).toHaveLength(1);
    expect(rows.filter((r) => r.action === 'update')).toHaveLength(1);
    // Step 8: the rows of this step are hers, of her workspace, with the time of the action.
    for (const r of [...rows, ...events]) {
      expect(r.actorUserId).toBe(maria.userId); // "с Мария като автор"
      expect(r.workspaceId).toBe(maria.workspaceId); // "с нейната кантора"
      expect(r.at).toMatch(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/); // "с часа на действието"
    }
  });
});
