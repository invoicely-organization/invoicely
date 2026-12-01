// S-06 Чужда кантора вижда „Нямаш достъп до тази фирма“, step 5 (doc "Регресионни сценарии (E2E)"; INV-86 К14, К16).
// Its own file, as the doc asks for a step added by a later task. Data: seed "Кантора А" with Фирма А ЕООД; seed
// "Кантора Б" with Фирма В ЕООД.
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { createCompany, EIK, FIRMA_A, FIRMA_V } from '../support/companies';
import { D, deadlinesPath, tasksPath } from '../support/deadlines';

test.skip(!isLocal, 'local stack only');

test('S-06 Чужда кантора вижда „Нямаш достъп до тази фирма“: стъпка 5 (INV-86)', async ({ page, kantora }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const firmaA = await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, FIRMA_A);
  const ivan = await kantora({ name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' });
  await createCompany(await accessToken(ivan.email, ivan.password), ivan.workspaceId, FIRMA_V);
  await page.goto(web('/'));
  await logIn(page, ivan);
  await expect(page.getByText('Фирма В ЕООД').first()).toBeVisible();

  await test.step('5. Отварям /c/{id на Фирма А}/deadlines и „Задачи“ на Фирма А: „Нямаш достъп до тази фирма“', async () => {
    for (const path of [deadlinesPath(firmaA), tasksPath(firmaA)]) {
      await page.goto(web(path));
      await expect(page.getByText(D.noAccess, { exact: true })).toBeVisible(); // INV-86 К14
      await expect(page.getByText('Фирма А ЕООД')).toHaveCount(0);
      await expect(page.getByText(EIK.firmaA)).toHaveCount(0);
      await expect(page.getByText(/ДДС за \d{2}\.\d{4}/)).toHaveCount(0);
      await expect(page.getByRole('button', { name: D.check, exact: true })).toHaveCount(0);
    }
  });
});
