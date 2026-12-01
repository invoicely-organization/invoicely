// S-02 Регистрацията създава кантора (doc "Регресионни сценарии (E2E)"; INV-80 К16; steps 1, 2 and 4 by INV-211 К8: the
// link and the button are "Създай профил", and the login of a workspace without companies opens on "Добави първата си
// фирма"; steps 4–7 by INV-109 К21, К24: „Кантора: …“ is in the menu of the avatar, not on top). Not @smoke: it registers a new person. Data: no account, a new email maria.{прогон}@kantora-test.test; the
// letter is read from the local mailbox.
import { expect, loggedIn, logIn, logOut, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { uniqueEmail } from '../support/kantora';
import {
  expectWorkspaceInAvatarMenu, MARIA_NAME, NEW_WORKSPACE_NAME, openRegistration, openWorkspaceScreen, R, register, registrationForm,
} from '../support/registration';
import { toast } from '../support/transfers';

test.skip(!isLocal, 'local stack only: registers a new person');

test('S-02 Регистрацията създава кантора', async ({ page, mail }) => {
  const email = uniqueEmail('maria', 'kantora-test.test'); // doc S-02: maria.{прогон}@kantora-test.test
  const password = 'Lipa-268'; // doc S-02 step 2: "парола от 8 знака" (made up)
  const f = registrationForm(page);
  let signups = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/auth/v1/signup')) signups += 1;
  });

  await test.step('1. На входа „Създай профил“; „Мария Тестова“, новият имейл, парола от 7 знака и „Създай профил“: „Поне 8 знака“; нищо не се праща (INV-211 К8)', async () => {
    await page.goto(web('/'));
    await openRegistration(page);
    await register(page, MARIA_NAME, email, 'Lipa-26'); // 7 characters
    await expect(page.getByText(R.min8, { exact: true })).toBeVisible(); // S-02 step 1 (INV-80 К2)
    const field = await f.password.boundingBox();
    const msg = await page.getByText(R.min8, { exact: true }).boundingBox();
    expect(msg?.y ?? 0).toBeGreaterThanOrEqual((field?.y ?? 0) + (field?.height ?? 0) - 1); // К2: "под полето"
    await page.waitForTimeout(500);
    expect(signups).toBe(0); // К2: "нищо не се праща"
  });

  await test.step('2. Парола от 8 знака и „Създай профил“: „Пратихме ти писмо на {имейл}. Потвърди имейла и влез.“', async () => {
    await f.password.fill(password);
    await f.submit.click();
    await expect(page.getByText(R.sent(email))).toBeVisible(); // S-02 step 2 (К1)
    expect(signups).toBe(1);
  });

  await test.step('3. Вход преди потвърждението: „Първо потвърди имейла си. Пратихме ти писмо.“; не влизам', async () => {
    await page.goto(web('/'));
    await logIn(page, { email, password });
    await expect(page.getByText(R.confirmFirst)).toBeVisible(); // S-02 step 3 (К3)
    await expect(loggedIn(page)).toHaveCount(0); // "не влизам"
  });

  await test.step('4. Линкът от писмото и вход: „Добави първата си фирма“; горе хапче „Кантора: …“ няма, а в менюто на аватара е „Кантора: Мария Тестова“ (INV-211 К8; INV-109 К21)', async () => {
    const link = await mail.confirmationLink(email);
    await page.goto(link).catch(() => undefined);
    await page.goto(web('/'));
    if ((await loggedIn(page).count()) === 0) await logIn(page, { email, password });
    await expect(page.getByRole('heading', { level: 1, name: R.firstCompany, exact: true })).toBeVisible(); // INV-211 К3, К8
    await expectWorkspaceInAvatarMenu(page, MARIA_NAME); // S-02 step 4 (К4; INV-109 К21)
  });

  await test.step('5. „Изход“ и вход отново: в менюто на аватара пак „Кантора: Мария Тестова“ (INV-109 К21)', async () => {
    await logOut(page);
    await logIn(page, { email, password });
    await expectWorkspaceInAvatarMenu(page, MARIA_NAME); // S-02 step 5 (К6; INV-109 К21)
  });

  await test.step('6. От менюто на аватара отварям „Кантора: Мария Тестова“, изтривам името и „Запиши“: „Задължително поле“; името не се сменя (INV-109 К21)', async () => {
    await openWorkspaceScreen(page); // through the row „Кантора: …“ of the menu of the avatar
    await page.getByLabel(R.workspaceName, { exact: true }).fill('');
    await page.getByRole('button', { name: R.save, exact: true }).click();
    await expect(page.getByText(R.required, { exact: true })).toBeVisible(); // S-02 step 6 (К11)
    await expectWorkspaceInAvatarMenu(page, MARIA_NAME); // "името не се сменя"
  });

  await test.step('7. „Счетоводна кантора Тест“, „Запиши“: „Записано“; след презареждане в менюто на аватара „Кантора: Счетоводна кантора Тест“ (INV-109 К21)', async () => {
    await page.getByLabel(R.workspaceName, { exact: true }).fill(NEW_WORKSPACE_NAME);
    await page.getByRole('button', { name: R.save, exact: true }).click();
    await expect(toast(page, 'Записано')).toBeVisible(); // INV-217 К4
    await expectWorkspaceInAvatarMenu(page, NEW_WORKSPACE_NAME); // S-02 step 7 (К10; INV-109 К21)
    await page.reload();
    await expectWorkspaceInAvatarMenu(page, NEW_WORKSPACE_NAME); // К10: "и след презареждане"
  });
});
