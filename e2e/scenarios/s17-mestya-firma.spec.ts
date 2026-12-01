// S-17 Местя фирма в друга кантора (doc "Регресионни сценарии (E2E)"; INV-87 К14). Data: seed "Кантора А" with Фирма
// А ЕООД and Фирма Б ООД; seed "Кантора Б" with Иван Тестов. Not @smoke: it moves a company.
import type { Page } from '@playwright/test';
import { expect, loggedIn, logIn, logOut, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { C, createCompany, EIK, FIRMA_A, FIRMA_B } from '../support/companies';
import { firmRow, openCardData } from '../support/dashboard';
import { accessToken } from '../support/registration';
import { moveDialog, PEOPLE, requestRow, sendRequest, T, toast, transfersOf } from '../support/transfers';

test.skip(!isLocal, 'local stack only');

// Out, and in as another person, once the login form is there for good (the logout lands on /login).
async function switchTo(page: Page, who: { email: string; password: string }): Promise<void> {
  await logOut(page);
  await expect(page).toHaveURL(/\/login/);
  await expect(loggedIn(page)).toHaveCount(0);
  await logIn(page, who);
  await expect(loggedIn(page)).toBeVisible();
}

test('S-17 Местя фирма в друга кантора', async ({ page, kantora }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: PEOPLE.maria, emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const mariaToken = await accessToken(maria.email, maria.password);
  const firmaA = await createCompany(mariaToken, maria.workspaceId, FIRMA_A);
  const firmaB = await createCompany(mariaToken, maria.workspaceId, FIRMA_B);
  const ivan = await kantora({ name: 'Кантора Б', fullName: PEOPLE.ivan, emailLocal: 'ivan', emailDomain: 'kantora-b.test' });

  await test.step('1. Мария, на картата на Фирма А ЕООД: празен имейл, после своя имейл: „Задължително поле“, после „Фирмата вече е в тази кантора“; заявка няма', async () => {
    await page.goto(web('/'));
    await logIn(page, maria);
    await expect(page.getByText('Фирма А ЕООД').first()).toBeVisible();
    await page.goto(web(`/c/${firmaA}`));
    await sendRequest(page, '');
    await expect(moveDialog(page).getByText(T.required, { exact: true })).toBeVisible(); // К2
    await sendRequest(page, maria.email);
    await expect(moveDialog(page).getByText(T.sameWorkspace, { exact: true })).toBeVisible(); // К2
    expect(await transfersOf(firmaA)).toHaveLength(0);
  });

  await test.step('2. Въвежда имейла на Иван: „Чака приемане от {имейла на Иван}“ и „Откажи заявката“', async () => {
    await sendRequest(page, ivan.email);
    await expect(toast(page, T.sent(ivan.email))).toBeVisible(); // К16
    await expect(page.getByText(T.waiting(ivan.email), { exact: true })).toBeVisible(); // К1
    await expect(page.getByRole('button', { name: T.cancel, exact: true })).toBeVisible(); // К1
  });

  await test.step('3. Влизам като Иван: „Заявка за преместване: Фирма А ЕООД от Кантора А“ с „Приеми“ и „Откажи“', async () => {
    await switchTo(page, ivan);
    const row = requestRow(page, 'Фирма А ЕООД', 'Кантора А');
    await expect(row).toBeVisible(); // К4
    await expect(row.getByRole('button', { name: T.accept, exact: true })).toBeVisible();
    await expect(row.getByRole('button', { name: T.decline, exact: true })).toBeVisible();
  });

  await test.step('4. Иван натиска „Приеми“: Фирма А ЕООД е в списъка му; картата „Данни на фирмата“ е със същите име и ЕИК в реда под заглавието, същите адрес и телефон, на същия адрес', async () => {
    await requestRow(page, 'Фирма А ЕООД', 'Кантора А').getByRole('button', { name: T.accept, exact: true }).click();
    await expect(toast(page, T.accepted('Фирма А ЕООД'))).toBeVisible(); // К18
    // INV-88 К26: the row of the list „Всички фирми“ opens „Задачи“; the card is „Данни на фирмата“ (S-05 step 4, К16).
    await firmRow(page, 'Фирма А ЕООД').getByText('Фирма А ЕООД', { exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${firmaA}/tasks$`));
    await openCardData(page, firmaA);
    await expect(page).toHaveURL(new RegExp(`/c/${firmaA}$`)); // К5: "на същия адрес"
    // INV-217 К1, К11: the title of the card is „Данни на фирмата“; the name and the ЕИК are in the line under it.
    await expect(page.getByRole('heading', { level: 1, name: 'Данни на фирмата', exact: true })).toBeVisible();
    const line = page.getByRole('main').locator('p').filter({ hasText: /^Фирма А ЕООД · / });
    await expect(line).toContainText(`ЕИК ${EIK.firmaA}`);
    for (const [label, value] of [
      [C.street, FIRMA_A.street],
      [C.city, FIRMA_A.city],
      [C.postalCode, FIRMA_A.postalCode],
      [C.phone, FIRMA_A.phone],
    ] as const) {
      await expect(page.getByRole('textbox', { name: label, exact: true })).toHaveValue(value ?? ''); // К5
    }
  });

  await test.step('5. Влизам като Мария: Фирма А ЕООД я няма; старият ѝ адрес показва „Нямаш достъп до тази фирма“', async () => {
    await switchTo(page, maria);
    await expect(page.getByText('Фирма Б ООД').first()).toBeVisible();
    await expect(page.getByText('Фирма А ЕООД')).toHaveCount(0); // К6
    await page.goto(web(`/c/${firmaA}`));
    await expect(page.getByText(T.noAccess, { exact: true })).toBeVisible(); // К6
  });

  await test.step('6. Мария иска преместване на Фирма Б ООД към Иван; Иван натиска „Откажи“: Фирма Б ООД остава в списъка на Мария', async () => {
    await page.goto(web(`/c/${firmaB}`));
    await sendRequest(page, ivan.email);
    await expect(page.getByText(T.waiting(ivan.email), { exact: true })).toBeVisible();
    await switchTo(page, ivan);
    const row = requestRow(page, 'Фирма Б ООД', 'Кантора А');
    await row.getByRole('button', { name: T.decline, exact: true }).click();
    await expect(toast(page, T.declined)).toBeVisible(); // К18
    await expect(row).toHaveCount(0);
    await switchTo(page, maria);
    await expect(page.getByText('Фирма Б ООД').first()).toBeVisible(); // К7
    expect((await transfersOf(firmaB))[0]?.status).toBe('declined');
  });
});
