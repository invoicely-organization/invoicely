// S-05 Намирам фирма и отварям картата ѝ (doc "Регресионни сценарии (E2E)"; INV-82 К15), steps 1–4; INV-83 adds step 5
// in s05-namiram-firma.inv-83.spec.ts. INV-88 К16 changes step 4: the row of the list opens „Задачи“ of the company
// (К26), and the card is „Данни на фирмата“ from „Още“ (INV-109); until „Още“ is there, the card is opened by its
// address. Since INV-88 the dashboard also names companies in „Днес“ and „Следващите 7 дни“, which the search does not
// filter (prototype A1-tablo--tarsene.png), so steps 1–4 look at the list „Всички фирми“. @smoke: locally the seed
// "Тестова кантора" gets Фирма А ЕООД and Фирма Б ООД through the api; on staging they are the seed of the test account
// (`pnpm seed:staging`, task Agent notes). Read-only on staging and no dates checked; the ЕИК of Фирма Б is read from its
// row, because on staging it is the seed's.
import type { Page } from '@playwright/test';
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { C, companyIdFromUrl, createCompany, expectShown, FIRMA_A, FIRMA_B, searchBox, workspaceIdOf } from '../support/companies';
import { firmRow, openCardData } from '../support/dashboard';

// The row of a company in the list „Всички фирми“ that holds its name and a 9- or 13-digit ЕИК.
function rowOf(page: Page, name: string) {
  return firmRow(page, name).filter({ hasText: /\b\d{9}(?:\d{4})?\b/ });
}

test('S-05 Намирам фирма и отварям картата ѝ', { tag: '@smoke' }, async ({ page, account }) => {
  if (isLocal) {
    const token = await accessToken(account.email, account.password);
    const ws = await workspaceIdOf(token);
    await createCompany(token, ws, FIRMA_A); // the doc's seed "Тестова кантора"
    await createCompany(token, ws, FIRMA_B);
  }
  let eikB = '';

  await test.step('1. Влизам: на / са Фирма А ЕООД и Фирма Б ООД, всяка с ЕИК', async () => {
    await page.goto(web('/'));
    await logIn(page, account);
    await expect(rowOf(page, 'Фирма А ЕООД')).toBeVisible(); // INV-82 К14: "с име и ЕИК"
    await expect(rowOf(page, 'Фирма Б ООД')).toBeVisible(); // К14
    eikB = /\b(\d{9}(?:\d{4})?)\b/.exec((await rowOf(page, 'Фирма Б ООД').textContent()) ?? '')?.[1] ?? '';
    expect(eikB).toMatch(/^\d{9}(\d{4})?$/);
  });

  await test.step('2. Търся „фирма а“: само Фирма А ЕООД', async () => {
    await searchBox(page).fill('фирма а');
    await expect(firmRow(page, 'Фирма А ЕООД')).toBeVisible(); // К14
    await expect(firmRow(page, 'Фирма Б ООД')).toHaveCount(0); // К14: "само"
  });

  await test.step('3. Търся по ЕИК-а от реда на Фирма Б ООД: само Фирма Б ООД', async () => {
    await searchBox(page).fill(eikB);
    await expect(firmRow(page, 'Фирма Б ООД')).toBeVisible(); // К14
    await expect(firmRow(page, 'Фирма А ЕООД')).toHaveCount(0); // К14: "само"
  });

  await test.step('4. Отварям Фирма А ЕООД: „Задачи“ на Фирма А ЕООД, на /c/{companyId}/tasks; от „Още“ „Данни на фирмата“: картата ѝ с името и ЕИК-а, на /c/{companyId}', async () => {
    await searchBox(page).fill('фирма а');
    const row = rowOf(page, 'Фирма А ЕООД');
    const eikA = /\b(\d{9}(?:\d{4})?)\b/.exec((await row.textContent()) ?? '')?.[1] ?? '';
    await row.getByText('Фирма А ЕООД', { exact: true }).click();
    await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}\/tasks$/); // INV-88 К26
    const id = companyIdFromUrl(page.url());
    await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'Задачи', exact: true })).toBeVisible(); // "„Задачи“"
    await expect(page.getByRole('main').getByText('Фирма А ЕООД', { exact: true })).toBeVisible(); // "на Фирма А ЕООД"
    await openCardData(page, id); // "От „Още“ избирам „Данни на фирмата“"
    await expect(page).toHaveURL(new RegExp(`/c/${id}$`)); // S-05 step 4 (ADR-001 §3)
    await page.waitForLoadState('networkidle');
    // INV-217 К1, К11: the title is „Данни на фирмата“; the name and the ЕИК are in the line under it.
    await expect(page.getByRole('heading', { level: 1, name: 'Данни на фирмата', exact: true })).toBeVisible();
    const line = page.getByRole('main').locator('p').filter({ hasText: /^Фирма А ЕООД · / });
    await expect(line).toContainText(`ЕИК ${eikA}`); // "картата ѝ с името и ЕИК-а"
    await expectShown(page, C.name, 'Фирма А ЕООД'); // the name in its field, as before
  });
});
