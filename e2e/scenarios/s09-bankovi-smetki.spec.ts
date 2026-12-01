// S-09 Банковите сметки и подсметките им (doc "Регресионни сценарии (E2E)"; INV-92 К17). Data: seed "Кантора А" with
// Фирма А ЕООД without bank accounts.
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { createCompany, FIRMA_A } from '../support/companies';
import { accountRow, openSection, P } from '../support/periods';
import { accountRowOf, addOnScreen, B, dialog, field, IBAN, openAddDialog, section, subaccountsOf, typeIban } from '../support/bank-accounts';

test.skip(!isLocal, 'local stack only');

test('S-09 Банковите сметки и подсметките им', async ({ page, kantora }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const firmaA = await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, FIRMA_A);
  await page.goto(web('/'));
  await logIn(page, maria);
  await expect(loggedIn(page)).toBeVisible();

  await test.step('1. Отварям картата на Фирма А и „Банкови сметки“: „Още няма банкови сметки“ и „Добави сметка“', async () => {
    await page.goto(web(`/c/${firmaA}`));
    await section(page).scrollIntoViewIfNeeded();
    await expect(section(page).getByText(B.empty, { exact: true })).toBeVisible(); // INV-92 К1
    await expect(section(page).getByRole('button', { name: B.add, exact: true })).toBeVisible(); // К1
  });

  await test.step('2. Въвеждам IBAN BG21STSA93000012345679: „Невалиден IBAN“; „Запиши“ не е активен', async () => {
    const d = await openAddDialog(page);
    await typeIban(d, IBAN.dskOneDigitChanged);
    await expect(d.getByText(B.invalidIban, { exact: true })).toBeVisible(); // К2
    await expect(d.getByRole('button', { name: B.save, exact: true })).toBeDisabled(); // К2
  });

  await test.step('3. Въвеждам „bg21 stsa 9300 0012 3456 78“ и натискам „Запиши“: „Банка ДСК“, EUR, после „по подразбиране“', async () => {
    const d = dialog(page);
    await typeIban(d, IBAN.dskTyped);
    await expect(field(d, B.bank)).toHaveValue(B.dsk); // К3
    await expect(d.getByRole('combobox', { name: B.currency, exact: true })).toContainText('EUR'); // К3
    await d.getByRole('button', { name: B.save, exact: true }).click();
    await expect(accountRowOf(page, IBAN.dsk).getByText(B.isDefault, { exact: true })).toBeVisible(); // К4
  });

  await test.step('4. Отварям „Сметкоплан“: 503.1 „Банка ДСК …5678“', async () => {
    await openSection(page, P.chart);
    await expect(accountRow(page, '503.1', B.subaccount(B.dsk, IBAN.dsk))).toBeVisible(); // К5
  });

  await test.step('5. Добавям BG44UNCR70001512345678 във валута USD: не е „по подразбиране“; нова подсметка на 504', async () => {
    await openSection(page, B.cardData);
    await addOnScreen(page, IBAN.unicredit, { currency: 'USD' });
    const row = accountRowOf(page, IBAN.unicredit);
    await expect(row).toBeVisible();
    await expect(row.getByText(B.isDefault, { exact: true })).toHaveCount(0); // К4
    await openSection(page, P.chart);
    await expect(accountRow(page, '504.1', B.subaccount(B.unicredit, IBAN.unicredit))).toBeVisible(); // К5
  });

  await test.step('6. Добавям пак BG21STSA93000012345678: „Тази сметка вече е добавена“; втора не се създава', async () => {
    await openSection(page, B.cardData);
    await addOnScreen(page, IBAN.dsk);
    const d = dialog(page);
    await expect(d.getByText(B.exists, { exact: true }).first()).toBeVisible(); // К7
    await d.getByRole('button', { name: B.cancel, exact: true }).click();
    await expect(accountRowOf(page, IBAN.dsk)).toHaveCount(1); // К7
  });

  await test.step('7. Правя втората сметка „по подразбиране“: първата вече не е', async () => {
    await accountRowOf(page, IBAN.unicredit).getByRole('button', { name: B.makeDefault, exact: true }).click();
    await expect(accountRowOf(page, IBAN.unicredit).getByText(B.isDefault, { exact: true })).toBeVisible(); // К6
    await expect(accountRowOf(page, IBAN.dsk).getByText(B.isDefault, { exact: true })).toHaveCount(0); // К6
  });

  await test.step('8. Махам сметката по подразбиране и потвърждавам: BG21 става „по подразбиране“; подсметката на 504 я няма', async () => {
    await accountRowOf(page, IBAN.unicredit).getByRole('button', { name: B.remove, exact: true }).click();
    const confirm = dialog(page, B.confirm(IBAN.unicredit)); // „Да махна ли сметката BG44 UNCR …5678? …“
    await expect(confirm.getByText(B.confirmDetail, { exact: true })).toBeVisible();
    await confirm.getByRole('button', { name: B.remove, exact: true }).click();
    await expect(confirm).toHaveCount(0); // the open dialog hides the list from the accessibility tree
    await expect(accountRowOf(page, IBAN.unicredit)).toHaveCount(0);
    await expect(accountRowOf(page, IBAN.dsk).getByText(B.isDefault, { exact: true })).toBeVisible(); // К10
    await openSection(page, P.chart);
    await expect(page.getByText(B.subaccount(B.unicredit, IBAN.unicredit), { exact: true })).toHaveCount(0); // К10
    expect((await subaccountsOf(firmaA)).map((s) => s.code)).toEqual(['503.1']);
  });
});
