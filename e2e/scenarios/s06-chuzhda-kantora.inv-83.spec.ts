// S-06 Чужда кантора вижда „Нямаш достъп до тази фирма“, step 3 (doc "Регресионни сценарии (E2E)"; INV-83 К15, К16).
// Its own file, as the doc asks for a step added by a later task. Data: seed "Кантора А" with Фирма А ЕООД; seed
// "Кантора Б" with Фирма В ЕООД.
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { C, createCompany, EIK, FIRMA_A, FIRMA_V } from '../support/companies';
import { chartPath, P, periodsPath } from '../support/periods';

test.skip(!isLocal, 'local stack only');

test('S-06 Чужда кантора вижда „Нямаш достъп до тази фирма“: стъпка 3 (INV-83)', async ({ page, kantora }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const firmaA = await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, FIRMA_A);
  const ivan = await kantora({ name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' });
  await createCompany(await accessToken(ivan.email, ivan.password), ivan.workspaceId, FIRMA_V);
  await page.goto(web('/'));
  await logIn(page, ivan);
  await expect(page.getByText('Фирма В ЕООД').first()).toBeVisible();

  await test.step('3. Отварям по адрес „Периоди“ и „Сметкоплан“ на Фирма А: „Нямаш достъп до тази фирма“', async () => {
    for (const path of [periodsPath(firmaA), chartPath(firmaA)]) {
      await page.goto(web(path));
      await expect(page.getByText(C.noAccess, { exact: true })).toBeVisible(); // INV-83 К15
      await expect(page.getByText('Фирма А ЕООД')).toHaveCount(0);
      await expect(page.getByText(EIK.firmaA)).toHaveCount(0);
      await expect(page.getByText(P.open, { exact: true })).toHaveCount(0);
    }
  });
});
