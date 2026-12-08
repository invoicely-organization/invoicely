// S-11 Сроковете от датата на старт и „Провери сега“ (doc "Регресионни сценарии (E2E)"; INV-86 К16). Data: seed
// "Кантора А" without companies; today is 30.11.2026, 10:00. The scenario moves the clock, so it runs alone (@clock).
// The contract is at the top of e2e/support/deadlines.ts.
import type { Page } from '@playwright/test';
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { DEFAULT_NOW } from '../support/clock';
import { box, C, CARD_URL, companyIdFromUrl, EIK, findEik, openAddCompany, saveButton, typeDate } from '../support/companies';
import { D, deadlinesPath, lastCheckTime, tasksPath, whileRefreshHeld } from '../support/deadlines';

test.skip(!isLocal, 'local stack only');

// The row of a deadline, a task or a reminder (ListRow of components, data-slot="list-row"): its title, its muted line
// and its chip.
function row(page: Page, title: string | RegExp) {
  return page
    .locator('main [data-slot="list-row"]')
    .filter({ has: page.getByText(title, { exact: typeof title === 'string' }) });
}

function employees(page: Page) {
  return page.getByRole('checkbox', { name: D.hasEmployees, exact: true });
}

// „Запиши“ on „Данни на фирмата“, waiting for the answer of the PATCH.
async function save(page: Page): Promise<void> {
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && /\/api\/v1\/companies\/[^/]+$/.test(r.url()));
  await saveButton(page).click();
  expect((await saved).status()).toBe(200);
}

function lastCheckText(page: Page) {
  return page.getByText(D.lastCheck).first();
}

test('S-11 Сроковете от датата на старт и „Провери сега“', { tag: '@clock' }, async ({ page, kantora, clock }) => {
  test.setTimeout(240_000);
  await clock.set(new Date(DEFAULT_NOW)); // "днес е 30.11.2026, 10:00"
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  let id = '';

  await test.step('1. Мария добавя фирма с ДДС регистрация от 01.03.2024 и дата на старт 01.09.2026 и отваря „Срокове“: „Има служители“ е включено; до минута ДДС и обр. 1 и обр. 6 за 09.2026, нищо за 08.2026', async () => {
    await page.goto(web('/'));
    await logIn(page, maria);
    await openAddCompany(page);
    await findEik(page, EIK.firmaD); // the fake VIES has no data: the fields by hand
    await box(page, C.name).fill('Фирма Д ООД');
    await typeDate(page, C.vatRegisteredFrom, '01.03.2024');
    await box(page, C.vatNumber).fill(`BG${EIK.firmaD}`);
    await typeDate(page, C.startDate, '01.09.2026');
    await expect(employees(page)).toBeChecked(); // INV-86 К6
    await saveButton(page).click();
    await expect(page).toHaveURL(CARD_URL);
    id = companyIdFromUrl(page.url());
    await page.goto(web(`/c/${id}`));
    await page.getByRole('link', { name: D.deadlines, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${deadlinesPath(id)}$`));
    // К10: no button pressed; the refresh of the creation brings them.
    await expect(row(page, D.vat('09.2026'))).toContainText(D.due('14.10.2026'), { timeout: 60_000 }); // К1
    await expect(row(page, D.forms('09.2026'))).toContainText(D.due('26.10.2026')); // К1, К2
    await expect(page.getByText(/за 08\.2026/)).toHaveCount(0); // К1
  });

  await test.step('2. По-надолу: „ДДС за 10.2026, до 16.11.2026“ с „изтекъл преди 14 дни“; „ДДС за 01.2027, до 15.02.2027“ се вижда, „ДДС за 02.2027“ не', async () => {
    await expect(row(page, D.vat('10.2026'))).toContainText(`${D.due('16.11.2026')} · ${D.overdueBy(14)}`); // К2, К3
    await expect(row(page, D.vat('01.2027'))).toContainText(D.due('15.02.2027')); // К4
    await expect(page.getByText(D.vat('02.2027'), { exact: true })).toHaveCount(0); // К4
  });

  await test.step('3. „Напомняния“: ГДД за 2026 до 30.06.2027, ГФО за 2026 до 30.09.2027, авансовите вноски по ЗКПО и Приложение 9, всяко с „напомняне“', async () => {
    await expect(page.getByText(D.reminders, { exact: true })).toBeVisible(); // К7
    await expect(row(page, D.gdd('2026'))).toContainText(D.due('30.06.2027')); // К7
    await expect(row(page, D.gdd('2026'))).toContainText(D.reminder);
    await expect(row(page, D.gfo('2026'))).toContainText(D.due('30.09.2027')); // К7
    await expect(row(page, D.gfo('2026'))).toContainText(D.reminder);
    await expect(row(page, new RegExp(`^${D.advance}`))).toContainText(D.reminder); // К7
    await expect(row(page, new RegExp(`^${D.appendix9}`))).toContainText(D.reminder); // К7 (with "Има служители")
  });

  await test.step('4. „Задачи“: сроковете по дата, най-ранният първо; изтеклите в червено с текста за срока; без напомнянията', async () => {
    // The link back of „Срокове“ (К20), in the screen: the menu of the company on top has „Задачи“ too (INV-109 К10).
    await page.getByRole('main').getByRole('link', { name: D.tasks, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${tasksPath(id)}$`));
    await expect(page.getByRole('heading', { level: 1, name: D.tasks, exact: true })).toBeVisible();
    // К17: the first by the order is the next step on top, with its days.
    await expect(page.getByText(`${D.vat('09.2026')}, ${D.overdueBy(47)}`, { exact: true })).toBeVisible();
    const titles = await page.getByText(/^(ДДС|обр\. 1 и обр\. 6) за \d{2}\.\d{4}$/).allTextContents();
    expect(titles.slice(0, 4)).toEqual([D.forms('09.2026'), D.vat('10.2026'), D.forms('10.2026'), D.vat('11.2026')]); // К8 by date
    await expect(row(page, D.forms('09.2026'))).toContainText(`${D.due('26.10.2026')} · ${D.overdueBy(35)}`); // К8, К23
    await expect(row(page, D.forms('09.2026'))).toContainText(D.overdue); // К8 "в червено"
    await expect(page.getByText(D.gdd('2026'))).toHaveCount(0); // К7
    await expect(page.getByText(D.reminder, { exact: true })).toHaveCount(0); // К7
  });

  await test.step('5. До бутона: „Провери сега“ и „Последна проверка: 30.11.2026, “ с час', async () => {
    await expect(page.getByRole('button', { name: D.check, exact: true })).toBeVisible(); // К11
    await expect(lastCheckText(page)).toHaveText(/^Последна проверка: 30\.11\.2026, \d{2}:\d{2}$/); // К11
  });

  await test.step('6. Изключва „Има служители“, записва, мести часа с 5 минути и „Провери сега“: бутонът е неактивен, докато върви; до 10 секунди обр. 1 и обр. 6 ги няма, „Последна проверка“ е с новия час', async () => {
    await page.goto(web(`/c/${id}`));
    await employees(page).uncheck();
    await save(page);
    await expect(employees(page)).not.toBeChecked();
    await clock.advance(5 * 60_000);
    // "с новия час": not earlier than the minute the clock was moved to (the checks of the save may refresh at that
    // time too, before the press).
    const moved = await clock.now();
    const newMinute = Math.floor(moved.getTime() / 60_000) * 60_000;
    await page.goto(web(deadlinesPath(id)));
    const button = page.getByRole('button', { name: D.check, exact: true });
    await expect(button).toBeEnabled();
    // The local refresh takes milliseconds: it is held while the test looks at the button.
    await whileRefreshHeld(id, async () => {
      await button.click();
      await expect(button).toBeDisabled(); // К12
    });
    await expect(page.getByText(D.forms('09.2026'), { exact: true })).toHaveCount(0, { timeout: 10_000 }); // К11
    await expect(page.getByText(/^обр\. 1 и обр\. 6 за/)).toHaveCount(0);
    await expect.poll(() => lastCheckTime(page), { timeout: 10_000 }).toBeGreaterThanOrEqual(newMinute); // К11 "с новия час"
    await expect(page.getByText(D.checked, { exact: true })).toBeVisible(); // К25
  });

  await test.step('7. Включва „Има служители“, записва и „Провери сега“: обр. 1 и обр. 6 се връщат', async () => {
    await page.goto(web(`/c/${id}`));
    await employees(page).check();
    await save(page);
    await expect(employees(page)).toBeChecked();
    await page.goto(web(deadlinesPath(id)));
    await page.getByRole('button', { name: D.check, exact: true }).click();
    await expect(row(page, D.forms('09.2026'))).toContainText(D.due('26.10.2026'), { timeout: 10_000 }); // К6
  });
  await clock.set(new Date(DEFAULT_NOW));
});
