// S-08 Липсващи данни за фактура: предупреждението идва и си отива (doc "Регресионни сценарии (E2E)"; INV-84 К16).
// Data: seed "Кантора А" with Фирма Б ООД without city and postal code (the other data there, without VAT registration).
// Not @smoke: it changes the company. The texts exactly as in the doc and in INV-84. Contract: e2e/support/findings.ts.
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { box, C, createCompany, FIRMA_B, saveButton } from '../support/companies';
import { dbNow, expectNoWarning, expectWarning, F, okDialog, openOkDialog, findingsOf, waitChecksRan } from '../support/findings';

test.skip(!isLocal, 'local stack only');

test('S-08 Липсващи данни за фактура: предупреждението идва и си отива', async ({ page, kantora }) => {
  test.setTimeout(480_000);
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const id = await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, { ...FIRMA_B, city: undefined, postalCode: undefined });

  await test.step('1. Отварям картата на Фирма Б ООД: до минута „Предупреждение“ и „Липсват данни за фактура: град, пощенски код“', async () => {
    await page.goto(web('/'));
    await logIn(page, maria);
    await expect(loggedIn(page)).toBeVisible();
    await page.goto(web(`/c/${id}`));
    await expectWarning(page, F.missing('град, пощенски код'), 70_000); // INV-84 К1
  });

  await test.step('2. Попълвам града и записвам: „Липсват данни за фактура: пощенски код“', async () => {
    await box(page, C.city).fill('Пловдив');
    await saveButton(page).click();
    await expectWarning(page, F.missing('пощенски код'), 70_000); // К3
  });

  await test.step('3. Попълвам пощенския код и записвам: предупреждението изчезва', async () => {
    await box(page, C.postalCode).fill('4000');
    await saveButton(page).click();
    await expectNoWarning(page, 70_000); // К4
  });

  await test.step('4. Изтривам града и записвам: пак „Предупреждение“ и „Липсват данни за фактура: град“', async () => {
    await box(page, C.city).fill('');
    await saveButton(page).click();
    await expectWarning(page, F.missing('град'), 70_000); // К7
  });

  await test.step('5. „Наред е“ с празна причина в „Защо е наред?“: „Въведи причина“; нищо не се записва', async () => {
    const d = await openOkDialog(page);
    await d.confirm.click();
    await expect(d.dialog.getByText(F.enterReason, { exact: true })).toBeVisible(); // К5
    expect((await findingsOf(id)).filter((f) => f.status === 'dismissed')).toEqual([]); // К5 "нищо не се записва"
  });

  await test.step('6. Причина „Клиентът сменя адреса, данните идват след месец“ и „Наред е“: предупреждението изчезва', async () => {
    const d = okDialog(page); // the dialog of step 5 stays open after the empty reason
    await expect(d.dialog).toBeVisible();
    await d.reason.fill(F.reason);
    await d.confirm.click();
    await expectNoWarning(page, 15_000); // К5
  });

  await test.step('7. Сменям телефона, записвам и чакам проверката да мине: предупреждението не се връща', async () => {
    const since = await dbNow();
    await box(page, C.phone).fill('+359 32 000 001');
    await saveButton(page).click();
    await waitChecksRan(id, since, 90_000);
    await page.reload();
    await expect(box(page, C.phone)).toHaveValue('+359 32 000 001');
    await expectNoWarning(page, 5_000); // К6
  });
});
