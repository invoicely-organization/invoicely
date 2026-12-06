// S-05 Намирам фирма и отварям картата ѝ, step 5 (doc "Регресионни сценарии (E2E)"; INV-83 К16; К2, К5, К14). Its own
// file, as the doc asks for a step added by a later task; steps 1–4 are in s05-namiram-firma.spec.ts. @smoke: locally
// the seed "Тестова кантора" gets Фирма А ЕООД and Фирма Б ООД through the api; on staging they are the seed of the
// test account, with their months and chart from the migration of К13. Read-only, no concrete dates. Since INV-88 the row
// of the list „Всички фирми“ opens „Задачи“ (К26), and the card is reached as step 4 reaches it (К16).
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { companyIdFromUrl, createCompany, FIRMA_A, FIRMA_B, searchBox, workspaceIdOf } from '../support/companies';
import { firmRow, openCardData } from '../support/dashboard';
import { accountRow, openSection, P } from '../support/periods';

test('S-05 Намирам фирма и отварям картата ѝ: стъпка 5 (INV-83)', { tag: '@smoke' }, async ({ page, account }) => {
  if (isLocal) {
    const token = await accessToken(account.email, account.password);
    const ws = await workspaceIdOf(token);
    await createCompany(token, ws, FIRMA_A);
    await createCompany(token, ws, FIRMA_B);
  }
  await page.goto(web('/'));
  await logIn(page, account);
  await searchBox(page).fill('фирма а');
  await firmRow(page, 'Фирма А ЕООД').getByText('Фирма А ЕООД', { exact: true }).click(); // S-05 step 4: „Задачи“
  await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}\/tasks$/);
  const id = companyIdFromUrl(page.url());
  await openCardData(page, id); // S-05 step 4: „Данни на фирмата“, the card
  await expect(page).toHaveURL(new RegExp(`/c/${id}$`));

  await test.step('5. „Периоди“, после „Сметкоплан“: месеци със „Счетоводство“ и „ДДС“, „отворен“; 503; без бутони за промяна', async () => {
    await openSection(page, P.periods);
    const month = /\d{2}\.\d{4}/;
    const row = (kind: string) =>
      page.locator('body *').filter({ hasText: month }).filter({ hasText: kind }).filter({ hasText: P.open }).last();
    await expect(row(P.accounting)).toBeVisible(); // INV-83 К2
    await expect(row(P.vat)).toBeVisible(); // К2

    await openSection(page, P.chart);
    await expect(accountRow(page, '503', 'Разплащателна сметка в основна валута')).toBeVisible(); // К5
    const writes = /(добави (под)?сметка|промени|редактирай|скрий|архив|изтрий|нова сметка)/i;
    await expect(page.getByRole('button', { name: writes })).toHaveCount(0); // К14
  });
});
