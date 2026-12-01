// S-13 Таблото: броячи, „Днес“ и търсене (doc "Регресионни сценарии (E2E)"; INV-88 К16). Data: seed „Кантора Табло“
// (Мария Тестова; Фирма Червена ЕООД, Фирма Жълта ООД, Фирма Зелена ЕООД); today is 30.11.2026.
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { scrollsSideways } from '../support/a11y';
import {
  B,
  firmRow,
  main,
  rowsIn,
  searchField,
  seedTablo,
  TABLO,
  tile,
  todayRegion,
} from '../support/dashboard';

test.skip(!isLocal, 'local stack only');

test('S-13 Таблото: броячи, „Днес“ и търсене', async ({ page, kantora }) => {
  test.setTimeout(150_000);
  const s = await seedTablo(kantora);

  await test.step('1. Влизам като Мария: горе „Спешно 1“, „Има работа 1“, „Наред 1“', async () => {
    await page.goto(web('/'));
    await logIn(page, s.maria);
    await expect(tile(page, B.red, 1)).toBeVisible(); // INV-88 К1
    await expect(tile(page, B.yellow, 1)).toBeVisible();
    await expect(tile(page, B.green, 1)).toBeVisible();
  });

  await test.step('2. Списъкът: Червена е „спешно“ с „ДДС за 09.2026, изтекъл преди 47 дни“; Жълта „има работа“; Зелена „наред“ с „ДДС за 11.2026, срок след 14 дни“', async () => {
    await expect(firmRow(page, TABLO.red)).toContainText(B.label.red); // К2
    await expect(firmRow(page, TABLO.red)).toContainText(`${B.vat('09.2026')}, ${B.overdueBy(47)}`); // К2
    await expect(firmRow(page, TABLO.yellow)).toContainText(B.label.yellow); // К3
    await expect(firmRow(page, TABLO.green)).toContainText(B.label.green); // К4
    await expect(firmRow(page, TABLO.green)).toContainText(`${B.vat('11.2026')}, ${B.inDays(14)}`); // К4
  });

  await test.step('3. Натискам „Спешно“: в списъка е само Фирма Червена ЕООД', async () => {
    await tile(page, B.red).click();
    await expect(firmRow(page, TABLO.red)).toBeVisible(); // К1
    await expect(firmRow(page, TABLO.yellow)).toHaveCount(0);
    await expect(firmRow(page, TABLO.green)).toHaveCount(0);
  });

  await test.step('4. Блокът „Днес“: Фирма Червена ЕООД, под нея Фирма Жълта ООД; Фирма Зелена ЕООД я няма', async () => {
    const rows = rowsIn(todayRegion(page));
    await expect(rows).toHaveCount(2); // К7
    await expect(rows.nth(0)).toContainText(TABLO.red);
    await expect(rows.nth(1)).toContainText(TABLO.yellow);
    await expect(todayRegion(page).getByText(TABLO.green)).toHaveCount(0); // К7
  });

  await test.step('5. „Отвори“ на Фирма Червена ЕООД: сроковете ѝ, на /c/{companyId}/deadlines', async () => {
    await rowsIn(todayRegion(page)).filter({ hasText: TABLO.red }).getByRole('link', { name: B.open, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${s.red}/deadlines$`)); // К8
    await expect(main(page).getByRole('heading', { level: 1, name: 'Срокове', exact: true })).toBeVisible();
  });

  await test.step('6. Връщам се на / и търся „фирма з“, после „няма такава“: само Фирма Зелена ЕООД; после „Няма фирми по търсенето“', async () => {
    await page.goto(web('/'));
    await searchField(page).fill('фирма з');
    await expect(firmRow(page, TABLO.green)).toBeVisible(); // К10
    await expect(firmRow(page, TABLO.red)).toHaveCount(0);
    await expect(firmRow(page, TABLO.yellow)).toHaveCount(0);
    await searchField(page).fill('няма такава');
    await expect(main(page).getByText(B.noMatch, { exact: true })).toBeVisible(); // К12
  });

  await test.step('7. Таблото на телефон (375 на 812 px): страницата не се превърта настрани', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(web('/'));
    await expect(firmRow(page, TABLO.red)).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false); // К15
  });
});
