// S-06 Чужда кантора вижда „Нямаш достъп до тази фирма“, step 6 (doc "Регресионни сценарии (E2E)"; INV-90 К9, К10).
// Its own file, as the doc asks for a step added by a later task. Data: seed "Кантора А" with Фирма А ЕООД; seed
// "Кантора Б" with Фирма В ЕООД.
import { expect, logIn, test } from '../support/test';
import { firmRow as dashboardRow } from '../support/dashboard';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { companyIdFromUrl, createCompany, EIK, FIRMA_A, FIRMA_V } from '../support/companies';
import { group, menu, menuSearch, openMenu, S, switcher } from '../support/switcher';

test.skip(!isLocal, 'local stack only');

test('S-06 Чужда кантора вижда „Нямаш достъп до тази фирма“: стъпка 6 (INV-90)', async ({ page, kantora }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, FIRMA_A);
  const ivan = await kantora({ name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' });
  const firmaV = await createCompany(await accessToken(ivan.email, ivan.password), ivan.workspaceId, FIRMA_V);
  await page.goto(web('/'));
  await logIn(page, ivan);
  // INV-88 К26: the row of the firm in the list „Всички фирми“ opens its „Задачи“; its card is opened by its address
  // until the menu of the firm (INV-109) is on the screens of a firm.
  await dashboardRow(page, FIRMA_V.name).getByText(FIRMA_V.name, { exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${firmaV}/tasks$`));
  await page.goto(web(`/c/${firmaV}`));
  await expect(page).toHaveURL(new RegExp(`/c/${firmaV}$`));
  expect(companyIdFromUrl(page.url())).toBe(firmaV);
  await expect(switcher(page)).toHaveText(FIRMA_V.name);

  await test.step('6. От картата на Фирма В ЕООД отварям менюто горе и търся с точния ЕИК на Фирма А: „Няма фирми по търсенето“', async () => {
    await openMenu(page);
    await menuSearch(page).fill(EIK.firmaA);
    await expect(menu(page).getByText(S.noMatch, { exact: true })).toBeVisible(); // INV-90 К9, К10
    await expect(menu(page).getByText(FIRMA_A.name)).toHaveCount(0);
    await expect(group(page, S.firms)).toHaveCount(0);
  });
});
