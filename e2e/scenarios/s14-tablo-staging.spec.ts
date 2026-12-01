// S-14 Таблото на staging (doc "Регресионни сценарии (E2E)"; INV-88 К16). @smoke: read only and no dates; locally the
// seed "Тестова кантора" gets Фирма А ЕООД and Фирма Б ООД through the api, on staging they are the seed of the test
// account (`pnpm seed:staging`). The search and the filters only read; the filter is taken off at the end.
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { createCompany, FIRMA_A, FIRMA_B, workspaceIdOf } from '../support/companies';
import { allFirms, B, firmRow, firmRowCount, main, rowsIn, searchField, tile, tileNumber, todayRegion } from '../support/dashboard';

const TILES = [B.red, B.yellow, B.green] as const;

test('S-14 Таблото на staging', { tag: '@smoke' }, async ({ page, account }) => {
  test.setTimeout(120_000);
  if (isLocal) {
    const token = await accessToken(account.email, account.password);
    const ws = await workspaceIdOf(token);
    await createCompany(token, ws, FIRMA_A); // the doc's seed "Тестова кантора"
    await createCompany(token, ws, FIRMA_B);
  }
  const counts = new Map<string, number>();

  await test.step('1. Влизам: горе „Спешно N“, „Има работа N“, „Наред N“; сборът им е броят фирми в „Всички фирми“', async () => {
    await page.goto(web('/'));
    await logIn(page, account);
    await expect(firmRow(page, FIRMA_A.name)).toBeVisible();
    for (const label of TILES) {
      await expect(tile(page, label)).toBeVisible(); // INV-88 К1
      counts.set(label, await tileNumber(page, label));
    }
    const sum = [...counts.values()].reduce((a, b) => a + b, 0);
    expect(sum).toBeGreaterThan(0);
    await expect.poll(() => firmRowCount(page)).toBe(sum); // К1: the sum is the number of the companies of the list
  });

  await test.step('2. Всеки ред на списъка е с „спешно“, „има работа“ или „наред“', async () => {
    const rows = await allFirms(page).getByRole('row').filter({ hasText: /ЕИК \d{9}/ }).allTextContents();
    expect(rows.length).toBeGreaterThan(0);
    for (const text of rows) {
      expect([B.label.red, B.label.yellow, B.label.green].some((l) => text.includes(l)), text).toBe(true); // К5 "винаги с надписа"
    }
  });

  await test.step('3. Блокът „Днес“: фирми с „Отвори“ или „Днес няма спешна работа“', async () => {
    const today = todayRegion(page);
    await expect(today).toBeVisible();
    const rows = rowsIn(today);
    if ((await rows.count()) === 0) {
      await expect(today.getByText(B.noWorkToday, { exact: true })).toBeVisible(); // К12
    } else {
      for (const row of await rows.all()) await expect(row.getByRole('link', { name: B.open, exact: true })).toBeVisible(); // К7
    }
  });

  await test.step('4. Натискам брояч с число над 0: в списъка са точно толкова фирми', async () => {
    const label = TILES.find((l) => (counts.get(l) ?? 0) > 0);
    if (label === undefined) throw new Error('every tile is 0');
    await tile(page, label).click();
    await expect(tile(page, label)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => firmRowCount(page)).toBe(counts.get(label)); // К1
    await tile(page, label).click(); // К21: the filter off again
    await expect(tile(page, label)).toHaveAttribute('aria-pressed', 'false');
  });

  await test.step('5. Търся „фирма а“, после „няма такава фирма“: Фирма А ЕООД; после „Няма фирми по търсенето“', async () => {
    await searchField(page).fill('фирма а');
    await expect(firmRow(page, FIRMA_A.name)).toBeVisible(); // К10
    await expect(firmRow(page, FIRMA_B.name)).toHaveCount(0);
    await searchField(page).fill('няма такава фирма');
    await expect(main(page).getByText(B.noMatch, { exact: true })).toBeVisible(); // К12
  });
});
