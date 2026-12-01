// S-06 Чужда кантора вижда „Нямаш достъп до тази фирма“ (doc "Регресионни сценарии (E2E)"; INV-82 К15), steps 1, 2 and
// 7. Steps 3–6 come with INV-83, INV-92, INV-86 and INV-90, each in its own file (s06-chuzhda-kantora.inv-NN.spec.ts).
// Data: seed "Кантора А" with Фирма А ЕООД; seed "Кантора Б" with Фирма В ЕООД.
import { expect, loggedIn, logIn, logOut, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { C, createCompany, EIK, FIRMA_A, FIRMA_V, searchBox } from '../support/companies';
import { firmRow } from '../support/dashboard';

test.skip(!isLocal, 'local stack only');

test('S-06 Чужда кантора вижда „Нямаш достъп до тази фирма“', async ({ page, kantora }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const firmaA = await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, FIRMA_A);
  const ivan = await kantora({ name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' });
  await createCompany(await accessToken(ivan.email, ivan.password), ivan.workspaceId, FIRMA_V);

  await test.step('1. Иван от Кантора Б: Фирма А ЕООД я няма в списъка му, и при търсене с ЕИК-а ѝ', async () => {
    await page.goto(web('/'));
    await logIn(page, ivan);
    await expect(page.getByText('Фирма В ЕООД').first()).toBeVisible(); // his own list is there
    await expect(page.getByText('Фирма А ЕООД')).toHaveCount(0); // INV-82 К12
    await searchBox(page).fill(EIK.firmaA);
    // INV-88: „Днес“ and „Следващите 7 дни“ keep naming his companies whatever the search; the search empties the list.
    await expect(firmRow(page, 'Фирма В ЕООД')).toHaveCount(0);
    await expect(page.getByText('Фирма А ЕООД')).toHaveCount(0); // К12: "и при търсене с ЕИК-а ѝ"
  });

  await test.step('2. Адресът на картата на Фирма А: „Нямаш достъп до тази фирма“; нищо от данните ѝ', async () => {
    await page.goto(web(`/c/${firmaA}`));
    await expect(page.getByText(C.noAccess, { exact: true })).toBeVisible(); // К12
    await expect(page.getByText('Фирма А ЕООД')).toHaveCount(0); // "нищо от данните ѝ не се вижда"
    await expect(page.getByText(EIK.firmaA)).toHaveCount(0);
    await expect(page.getByText(FIRMA_A.phone ?? '')).toHaveCount(0);
  });

  await test.step('7. Влизам като Мария: Фирма А ЕООД е в нейния списък, с данните си', async () => {
    await page.goto(web('/'));
    await logOut(page);
    await expect(loggedIn(page)).toHaveCount(0);
    await logIn(page, maria);
    await expect(page.getByText('Фирма А ЕООД').first()).toBeVisible(); // К12
    await expect(page.getByText(EIK.firmaA).first()).toBeVisible(); // "с данните си": the name and ЕИК of the list (К14)
  });
});
