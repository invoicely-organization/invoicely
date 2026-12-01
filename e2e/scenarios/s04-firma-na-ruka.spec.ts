// S-04 Добавям фирма на ръка; дубликат (doc "Регресионни сценарии (E2E)"; INV-82 К15; INV-210 К10: after the ЕИК I
// press "Намери"). Data: seed "Кантора А" with
// Фирма А ЕООД; seed "Кантора Б"; the fake VIES has no data for Фирма Д and answers Фирма Е with an error
// (e2e/fixtures/vies.json).
import { expect, logIn, logOut, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import {
  box, C, CARD_URL, companiesOf, createCompany, EIK, FIRMA_A, findEik, openAddCompany, saveButton,
} from '../support/companies';

test.skip(!isLocal, 'local stack only');

test('S-04 Добавям фирма на ръка; дубликат', async ({ page, kantora }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const firmaA = await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, FIRMA_A);
  const ivan = await kantora({ name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' });

  await test.step('1. Мария, „Добави фирма“, ЕИК-ът на Фирма Д и „Намери“: „Няма данни във VIES, въведи ги на ръка“', async () => {
    await page.goto(web('/'));
    await logIn(page, maria);
    await openAddCompany(page);
    await findEik(page, EIK.firmaD);
    await expect(page.getByText(C.viesNoData, { exact: true })).toBeVisible(); // INV-82 К3; INV-210 К5, К10
  });

  await test.step('2. Името „Фирма Д ООД“, без адрес, „Запиши“: картата на Фирма Д ООД', async () => {
    await box(page, C.name).fill('Фирма Д ООД');
    await saveButton(page).click();
    await expect(page).toHaveURL(CARD_URL); // К3, К5: "липсващият адрес не спира записа"
    await expect(page.getByText('Фирма Д ООД').first()).toBeVisible();
  });

  await test.step('3. „Добави фирма“ с ЕИК-а на Фирма Е и „Намери“: „VIES не отговаря, въведи данните на ръка“; полетата се попълват на ръка', async () => {
    await page.goto(web('/'));
    await openAddCompany(page);
    await findEik(page, EIK.firmaE);
    await expect(page.getByText(C.viesDown, { exact: true })).toBeVisible(); // К4; INV-210 К5, К10
    await box(page, C.name).fill('Фирма Е ЕООД');
    await expect(box(page, C.name)).toHaveValue('Фирма Е ЕООД'); // К4: "полетата се попълват на ръка"
  });

  await test.step('4. „Добави фирма“ с ЕИК-а на Фирма А ЕООД, „Намери“ и „Запиши“: „Фирмата вече е в кантората“ с линк; втора фирма няма', async () => {
    await page.goto(web('/'));
    await openAddCompany(page);
    await findEik(page, EIK.firmaA);
    await box(page, C.name).fill('Фирма А ЕООД');
    await saveButton(page).click();
    await expect(page.getByText(C.duplicate, { exact: true })).toBeVisible(); // К7
    await expect(page.locator(`a[href*="/c/${firmaA}"]`).first()).toBeVisible(); // К7: "с линк към нея"
    expect((await companiesOf(maria.workspaceId)).filter((r) => r.eik === EIK.firmaA)).toHaveLength(1); // К7
  });

  await test.step('5. Натискам линка: картата на Фирма А ЕООД', async () => {
    await page.locator(`a[href*="/c/${firmaA}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`/c/${firmaA}`)); // К7
    await expect(page.getByText('Фирма А ЕООД').first()).toBeVisible();
  });

  await test.step('6. Иван от Кантора Б добавя фирма със същия ЕИК: записът минава; нищо за Кантора А', async () => {
    await logOut(page);
    await page.goto(web('/'));
    await logIn(page, ivan);
    await openAddCompany(page);
    await findEik(page, EIK.firmaA);
    await box(page, C.name).fill('Фирма А ЕООД');
    await saveButton(page).click();
    await expect(page).toHaveURL(CARD_URL); // К8
    await expect(page.getByText(C.duplicate)).toHaveCount(0); // К8
    await expect(page.getByText('Кантора А')).toHaveCount(0); // К8: "формата не казва нищо за Кантора А"
    expect((await companiesOf(ivan.workspaceId)).map((r) => r.eik)).toEqual([EIK.firmaA]);
  });
});
