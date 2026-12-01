// S-18 Одитът пази ключовите действия, step 4 (INV-92 К16, К17): its own file, as the doc says for the steps of a later
// task. Not @smoke: the audit is read from the database of the local stack. Data: Мария with her workspace and a company
// (the seed instead of the registration of step 1 and the company of step 3, which s18-odit.spec.ts and
// s18-odit.inv-82.spec.ts cover).
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { createCompany, FIRMA_A } from '../support/companies';
import { accountRowOf, addOnScreen, bankAccountsOf, IBAN, section } from '../support/bank-accounts';

test.skip(!isLocal, 'local stack only: the audit is read from the database');

test('S-18 стъпка 4 (INV-92): Мария добавя банкова сметка: редове за сметката и за подсметката ѝ', async ({ page, kantora, audit }) => {
  const maria = await kantora({ name: 'Мария Тестова', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-test.test' });
  const companyId = await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, FIRMA_A);

  await test.step('4. Добавя банкова сметка: редове за сметката и за подсметката ѝ', async () => {
    await page.goto(web('/'));
    await logIn(page, maria);
    await expect(loggedIn(page)).toBeVisible();
    await page.goto(web(`/c/${companyId}`));
    await expect(section(page)).toBeVisible();
    await addOnScreen(page, IBAN.dsk);
    await expect(accountRowOf(page, IBAN.dsk)).toBeVisible();

    const [account] = await bankAccountsOf(companyId);
    expect(account).toBeDefined();
    const rows = await audit.rows(maria.workspaceId);
    const ofAccount = rows.filter((r) => r.tableName === 'bank_accounts' && r.rowId === account?.id);
    const ofSub = rows.filter((r) => r.tableName === 'chart_accounts' && r.rowId === account?.chartAccountId);
    expect(ofAccount.map((r) => r.action)).toEqual(['insert']); // S-18 step 4: the account
    expect(ofSub.map((r) => r.action)).toEqual(['insert']); // S-18 step 4: its sub-account
    for (const r of [...ofAccount, ...ofSub]) {
      expect(r.actorUserId).toBe(maria.userId); // step 8: "с Мария като автор"
      expect(r.workspaceId).toBe(maria.workspaceId); // "с нейната кантора"
      expect(r.at).toMatch(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/); // "с часа на действието"
    }
  });
});
