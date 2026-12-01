// S-10 Каня колега: еднакви права и премахване (doc "Регресионни сценарии (E2E)"; INV-85 К18). Not @smoke: it
// registers a person and changes the team. Data: seed "Кантора А" with Фирма А ЕООД and Фирма Б ООД; Георги Тестов
// without an account, email georgi.{прогон}@kantora-test.test; today is 30.11.2026. Фирма Ж ЕООД is added through the
// route of INV-82 (the step checks what Георги sees, not the form of INV-82).
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, web, webUrl } from '../support/env';
import { newPassword, uniqueEmail } from '../support/kantora';
import { openRegistration, R, registrationForm, topBar } from '../support/registration';
import {
  createCompany, E, FIRMA_A, FIRMA_B, FIRMA_ZH, GEORGI, inviteOnScreen, MARIA, membershipsOf, openDialog, openTeam,
  rowOf, tokenFor, workspacesCreatedBy,
} from '../support/team';
import { query } from '../support/db';

test.skip(!isLocal, 'local stack only: registers a new person');

test('S-10 Каня колега: еднакви права и премахване', async ({ page, browser, kantora, mail }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: MARIA, emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const mariaToken = await tokenFor(maria);
  const a = await createCompany(mariaToken, maria.workspaceId, FIRMA_A);
  await createCompany(mariaToken, maria.workspaceId, FIRMA_B);
  const georgiEmail = uniqueEmail('georgi', 'kantora-test.test');
  const georgiPassword = newPassword();
  let link = '';
  const georgiCtx = await browser.newContext(); // "в друг браузър"
  const g = await georgiCtx.newPage();

  try {
    await test.step('1. Мария отваря „Кантора“, „Екип“, „Покани“ и въвежда имейл без „@“: „Невалиден имейл“', async () => {
      await page.goto(web('/'));
      await logIn(page, maria);
      await expect(topBar(page)).toContainText(R.workspaceOf('Кантора А'));
      await openTeam(page);
      await inviteOnScreen(page, 'georgi.kantora-test.test');
      await expect(page.getByText(E.invalidEmail, { exact: true })).toBeVisible(); // INV-85 К2
    });

    await test.step('2. Имейлът на Георги и „Покани“: линкът, „Копирай линка“ и „Важи до 07.12.2026“; избор на фирми или права няма', async () => {
      await expect(page.getByRole('checkbox')).toHaveCount(0); // К1
      await expect(page.getByRole('combobox')).toHaveCount(0); // К1
      await inviteOnScreen(page, georgiEmail);
      await expect(page.getByRole('button', { name: E.copyLink, exact: true })).toBeVisible(); // К1
      await expect(page.getByText(E.validUntil('07.12.2026'))).toBeVisible(); // К1
      const shown = await page.evaluate(
        () => `${document.body.innerText} ${[...document.querySelectorAll('input, textarea')].map((i) => (i as HTMLInputElement).value).join(' ')}`,
      );
      const found = shown.match(new RegExp(`${webUrl().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/\\S+`));
      expect(found).not.toBeNull(); // К1: "линкът"
      link = found?.[0] ?? '';
    });

    await test.step('3. Георги, в друг браузър, отваря линка, регистрира се, потвърждава имейла и влиза: той е в Кантора А; своя кантора няма', async () => {
      await g.goto(link);
      const f = registrationForm(g);
      if (!(await f.name.isVisible())) await openRegistration(g);
      await f.name.fill(GEORGI);
      if (await f.email.isEditable()) await f.email.fill(georgiEmail);
      await f.password.fill(georgiPassword);
      await f.submit.click();
      await expect(g.getByText(R.sent(georgiEmail))).toBeVisible();
      await g.goto(await mail.confirmationLink(georgiEmail)).catch(() => undefined);
      await g.goto(link);
      if ((await loggedIn(g).count()) === 0) {
        await logIn(g, { email: georgiEmail, password: georgiPassword });
        if (!g.url().startsWith(link)) await g.goto(link);
      }
      await g.getByRole('button', { name: /^Приеми/ }).click({ timeout: 3_000 }).catch(() => undefined);
      await expect(topBar(g)).toContainText(R.workspaceOf('Кантора А')); // К4
      const [u] = await query<{ id: string }>('select id::text as id from auth.users where email = $1', [georgiEmail]);
      expect((await membershipsOf(u?.id ?? '')).map((m) => m.workspaceId)).toEqual([maria.workspaceId]); // К4
      expect(await workspacesCreatedBy(u?.id ?? '')).toBe(0); // К4: "своя кантора няма"
    });

    await test.step('4. Георги отваря `/`: Фирма А ЕООД и Фирма Б ООД; Мария добавя Фирма Ж ЕООД и Георги я вижда след презареждане', async () => {
      await g.goto(web('/'));
      await expect(g.getByText(FIRMA_A.name).first()).toBeVisible(); // К5
      await expect(g.getByText(FIRMA_B.name).first()).toBeVisible(); // К5
      await createCompany(mariaToken, maria.workspaceId, FIRMA_ZH);
      await g.reload();
      await expect(g.getByText(FIRMA_ZH.name).first()).toBeVisible(); // К5
    });

    await test.step('5. Георги отваря „Екип“: има „Покани“; до Мария, „създал кантората“, няма „Премахни“', async () => {
      await openTeam(g);
      await expect(g.getByRole('button', { name: E.invite, exact: true }).first()).toBeVisible(); // К6
      const mariaRow = rowOf(g, MARIA);
      await expect(mariaRow.first()).toContainText(E.creator); // К13
      await expect(mariaRow.getByRole('button', { name: E.remove, exact: true })).toHaveCount(0); // К13
    });

    await test.step('6. Георги отваря същия линк пак: „Поканата вече е използвана“', async () => {
      await g.goto(link);
      await expect(g.getByText(E.used)).toBeVisible(); // К7
    });

    await test.step('7. Мария натиска „Премахни“ до Георги: „Да премахна ли Георги Тестов от кантората? …“; потвърждава', async () => {
      await page.reload();
      await rowOf(page, GEORGI).getByRole('button', { name: E.remove, exact: true }).click();
      const dialog = openDialog(page);
      await expect(dialog).toContainText(E.removeQuestion(GEORGI)); // К12
      await dialog.getByRole('button').filter({ hasNotText: 'Откажи' }).last().click();
      await expect(rowOf(page, GEORGI)).toHaveCount(0);
    });

    await test.step('8. Георги отваря картата на Фирма А: „Нямаш достъп до тази фирма“', async () => {
      await g.goto(web(`/c/${a}`));
      await expect(g.getByText(E.noAccess)).toBeVisible(); // К12
    });
  } finally {
    await georgiCtx.close();
  }
});
