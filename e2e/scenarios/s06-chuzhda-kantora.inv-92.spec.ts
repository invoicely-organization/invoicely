// S-06 Чужда кантора вижда „Нямаш достъп до тази фирма“, step 4 (doc "Регресионни сценарии (E2E)"; INV-92 К15, К17).
// Its own file, as the doc asks for a step added by a later task. „Банкови сметки“ is a section of the card with no
// address of its own (INV-92 К18), so "по адрес" is the address of the card, /c/{id на Фирма А}. Data: seed "Кантора А"
// with Фирма А ЕООД and one bank account; seed "Кантора Б" with Фирма В ЕООД.
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { C, createCompany, EIK, FIRMA_A, FIRMA_V } from '../support/companies';
import { B, createBankAccount, IBAN } from '../support/bank-accounts';

test.skip(!isLocal, 'local stack only');

test('S-06 Чужда кантора вижда „Нямаш достъп до тази фирма“: стъпка 4 (INV-92)', async ({ page, kantora }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const mariaToken = await accessToken(maria.email, maria.password);
  const firmaA = await createCompany(mariaToken, maria.workspaceId, FIRMA_A);
  await createBankAccount(mariaToken, firmaA, { iban: IBAN.dsk, bankName: B.dsk });
  const ivan = await kantora({ name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' });
  await createCompany(await accessToken(ivan.email, ivan.password), ivan.workspaceId, FIRMA_V);
  await page.goto(web('/'));
  await logIn(page, ivan);
  await expect(page.getByText('Фирма В ЕООД').first()).toBeVisible();

  await test.step('4. Отварям по адрес „Банкови сметки“ на Фирма А: „Нямаш достъп до тази фирма“', async () => {
    await page.goto(web(`/c/${firmaA}`));
    await expect(page.getByText(C.noAccess, { exact: true })).toBeVisible(); // INV-92 К15
    await expect(page.getByText(B.section, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: B.add, exact: true })).toHaveCount(0);
    await expect(page.getByText(B.grouped(IBAN.dsk))).toHaveCount(0);
    await expect(page.getByText('Фирма А ЕООД')).toHaveCount(0);
    await expect(page.getByText(EIK.firmaA)).toHaveCount(0);
  });
});
