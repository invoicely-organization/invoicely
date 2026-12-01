// S-16 Превключвам фирма от менюто горе (doc "Регресионни сценарии (E2E)"; INV-90 К1–К6, К8). @smoke: locally the seed
// "Тестова кантора" gets Фирма А ЕООД and Фирма Б ООД through the api; on staging they are the seed of the test
// account. Read-only on staging: step 6 types into a field and discards it, nothing is saved. „Срокове“ is the section
// of INV-86 at /c/{id}/deadlines.
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { C, companyIdFromUrl, createCompany, FIRMA_A, FIRMA_B, workspaceIdOf } from '../support/companies';
import { firmRow as dashboardRow } from '../support/dashboard';
import { deadlinesPath } from '../support/deadlines';
import { allFirmsRow, firmRow, group, logo, menu, menuSearch, namesIn, openMenu, S, switcher, unsavedQuestion } from '../support/switcher';

const A = 'Фирма А ЕООД';
const B = 'Фирма Б ООД';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

test('S-16 Превключвам фирма от менюто горе', { tag: '@smoke' }, async ({ page, account }) => {
  if (isLocal) {
    const token = await accessToken(account.email, account.password);
    const ws = await workspaceIdOf(token);
    await createCompany(token, ws, FIRMA_A); // the doc's seed "Тестова кантора"
    await createCompany(token, ws, FIRMA_B);
  }
  let idA = '';
  let idB = '';

  await test.step('1. Влизам: на / в превключвателя горе, вдясно от „Invoicely“, пише „Всички фирми“', async () => {
    await page.goto(web('/'));
    await logIn(page, account);
    await expect(switcher(page)).toHaveText(S.allFirms); // INV-90 К1
    const l = await logo(page).boundingBox();
    const s = await switcher(page).boundingBox();
    expect(l).not.toBeNull();
    expect(s).not.toBeNull();
    if (l !== null && s !== null) {
      expect(s.x).toBeGreaterThanOrEqual(l.x + l.width); // К14: вдясно от „Invoicely“
      expect(s.x - (l.x + l.width)).toBeLessThanOrEqual(16); // К14: веднага
      expect(Math.abs(s.y + s.height / 2 - (l.y + l.height / 2))).toBeLessThanOrEqual(2); // on the same line
    }
  });

  await test.step('2. Отварям Фирма А ЕООД и „Срокове“: горе е „Фирма А ЕООД“', async () => {
    // INV-88 К26: the row of the firm in the list „Всички фирми“ opens its „Задачи“ („Днес“ and „Следващите 7 дни“
    // above the list name the firms too); „Срокове“ is opened by its address until the menu of the firm (INV-109) is on
    // the screens of a firm.
    await dashboardRow(page, A).getByText(A, { exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${UUID}/tasks$`));
    idA = companyIdFromUrl(page.url());
    await page.goto(web(deadlinesPath(idA)));
    await expect(page).toHaveURL(new RegExp(`/c/${idA}/deadlines$`));
    await expect(switcher(page)).toHaveText(A); // К1
  });

  await test.step('3. Натискам името горе и пиша „фирма б“: в менюто е само Фирма Б ООД', async () => {
    await openMenu(page);
    await menuSearch(page).fill('фирма б');
    await expect(menu(page).getByText(A, { exact: true })).toHaveCount(0); // К2: "само"
    await expect(group(page, S.firms).getByRole('button')).toHaveCount(1); // К2
    await expect(firmRow(page, B)).toBeVisible();
  });

  await test.step('4. Избирам я: „Срокове“ на Фирма Б ООД, на /c/{id на Фирма Б}/deadlines', async () => {
    await firmRow(page, B).click();
    await expect(page).toHaveURL(new RegExp(`/c/${UUID}/deadlines$`)); // К3
    idB = companyIdFromUrl(page.url());
    expect(idB).not.toBe(idA);
    await expect(switcher(page)).toHaveText(B);
    await expect(page.getByRole('main').getByRole('heading', { level: 1, name: S.deadlines })).toBeVisible();
    await expect(menu(page)).toHaveCount(0); // К17: the panel is closed
  });

  await test.step('5. Отварям менюто: под „Последно отворени“ са Фирма Б ООД и Фирма А ЕООД, в този ред', async () => {
    await openMenu(page);
    await expect(menuSearch(page)).toHaveValue(''); // a new opening starts without the old search
    await expect(group(page, S.recent).getByRole('button')).toHaveCount(2);
    expect(await namesIn(group(page, S.recent), [A, B])).toEqual([B, A]); // К5
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
  });

  await test.step('6. В картата на Фирма Б ООД пиша в телефона, без да записвам, и избирам Фирма А ЕООД: въпросът; „Остани“ ме оставя; „Откажи промените“ отваря Фирма А', async () => {
    // „Срокове“ (INV-86) leads back to „Задачи“, not to the card: the card is opened by its address.
    await page.goto(web(`/c/${idB}`));
    await expect(switcher(page)).toHaveText(B);
    const phone = page.getByRole('textbox', { name: C.phone, exact: true });
    await expect(phone).not.toHaveValue('');
    const typed = '+359 2 111 1111';
    await phone.fill(typed);
    await openMenu(page);
    await firmRow(page, A).click();
    await expect(unsavedQuestion(page)).toBeVisible(); // К6
    const stay = unsavedQuestion(page).getByRole('button', { name: S.stay, exact: true });
    await expect(stay).toBeFocused(); // К6: „Остани“ (по подразбиране)
    await expect(unsavedQuestion(page).getByRole('button', { name: S.discard, exact: true })).toBeVisible();
    await stay.click();
    await expect(unsavedQuestion(page)).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/c/${idB}$`)); // К6: остава във Фирма Б
    await expect(phone).toHaveValue(typed); // К6: с промяната

    await openMenu(page);
    await firmRow(page, A).click();
    await unsavedQuestion(page).getByRole('button', { name: S.discard, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${idA}$`)); // К6: отваря Фирма А
    await expect(switcher(page)).toHaveText(A);
    await expect(page.getByRole('textbox', { name: C.name, exact: true })).toHaveValue(A);
    await expect(page.getByRole('textbox', { name: C.phone, exact: true })).not.toHaveValue(typed);
  });

  await test.step('7. Само с клавиатура: Tab до менюто, Enter, три пъти стрелка надолу, Enter; после Enter и Esc', async () => {
    await logo(page).focus();
    await page.keyboard.press('Tab');
    await expect(switcher(page)).toBeFocused(); // К8: Tab до менюто
    await page.keyboard.press('Enter');
    await expect(menu(page)).toBeVisible(); // К8: отварям с Enter
    await expect(menuSearch(page)).toBeFocused();
    await expect(group(page, S.recent).getByRole('button')).toHaveCount(2);
    await page.keyboard.press('ArrowDown'); // „Всички фирми“
    await expect(allFirmsRow(page)).toBeFocused();
    await page.keyboard.press('ArrowDown'); // Фирма А ЕООД, the last opened
    await expect(firmRow(page, A)).toBeFocused();
    await page.keyboard.press('ArrowDown'); // Фирма Б ООД
    await expect(firmRow(page, B)).toBeFocused();
    await page.keyboard.press('Enter'); // К8: избирам с Enter
    await expect(page).toHaveURL(new RegExp(`/c/${idB}$`));
    await expect(switcher(page)).toHaveText(B);
    await expect(menu(page)).toHaveCount(0);

    await switcher(page).focus();
    await page.keyboard.press('Enter');
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press('Escape'); // К8: затварям с Esc
    await expect(menu(page)).toHaveCount(0);
    await expect(switcher(page)).toBeFocused(); // К8: фокусът се връща на бутона
  });

  await test.step('8. Натискам „Всички фирми“ в менюто: таблото, на /', async () => {
    await openMenu(page);
    await allFirmsRow(page).click();
    await expect(page).toHaveURL(web('/')); // К4
    await expect(switcher(page)).toHaveText(S.allFirms);
  });
});
