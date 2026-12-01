// S-01 Вход, грешна парола и изход (doc "Регресионни сценарии (E2E)"; INV-94 К2). @smoke: runs locally in every PR
// and against staging with the test account. Data: seed "Тестова кантора" (the `account` fixture); on staging the test
// account. It does not check "Още нямаш фирми": on staging the account has Фирма А and Фирма Б (INV-94 Agent notes).
// Read-only on staging; no dates checked.
import { avatarMenu, expect, loggedIn, loginForm, logIn, logOut, test, T } from '../support/test';
import { web } from '../support/env';
import type { Page } from '@playwright/test';

async function onLoginScreen(page: Page): Promise<void> {
  const f = loginForm(page);
  await expect(f.email).toBeVisible(); // S-01 step 1: "Имейл" (INV-68 К1)
  await expect(f.password).toBeVisible(); // "Парола"
  await expect(f.login).toBeVisible(); // "Вход"
  await expect(f.logout).toHaveCount(0); // "без списъка с фирми": nothing of the logged-in screen
  await expect(avatarMenu(page)).toHaveCount(0); // nor the avatar menu of a logged-in user (INV-100 К2)
}

test('S-01 Вход, грешна парола и изход', { tag: '@smoke' }, async ({ page, account }) => {
  const f = loginForm(page);

  await test.step('1. Отварям / без вход: екранът за вход с „Имейл“, „Парола“ и „Вход“', async () => {
    await page.goto(web('/'));
    await onLoginScreen(page); // S-01 step 1 (INV-68 К1)
  });

  await test.step('2. „Вход“ с празни полета: под тях „Задължително поле“; оставам на входа', async () => {
    await f.login.click();
    await expect(page.getByText(T.required, { exact: true })).toHaveCount(2); // S-01 step 2 (INV-68 К4): under both
    await onLoginScreen(page);
  });

  await test.step('3. Имейлът на акаунта с грешна парола: „Грешен имейл или парола“; оставам на входа', async () => {
    await logIn(page, { email: account.email, password: `${account.password}-greshna` });
    await expect(page.getByText(T.wrongCredentials)).toBeVisible(); // S-01 step 3 (INV-68 К3)
    await onLoginScreen(page);
  });

  await test.step('4. Вярната парола: на / съм, а горе е „Изход“', async () => {
    await f.password.fill(account.password);
    await f.login.click();
    // S-01 step 4 (INV-68 К5): "горе е „Изход“"; since INV-100 К2 it is in the avatar menu of the top bar.
    await expect(loggedIn(page)).toBeVisible();
    await expect(page).toHaveURL((u) => u.pathname === '/'); // "на / съм"
    const box = await loggedIn(page).boundingBox();
    expect(box?.y ?? Infinity).toBeLessThan(200); // "горе": in the top bar
    await expect(f.email).toHaveCount(0);
  });

  await test.step('5. Презареждам: още съм влязъл', async () => {
    await page.reload();
    await expect(loggedIn(page)).toBeVisible(); // S-01 step 5 (INV-68 К6)
    await expect(f.email).toHaveCount(0);
  });

  await test.step('6. „Изход“, после „Назад“: и в двата случая екранът за вход, без списъка с фирми', async () => {
    await logOut(page); // INV-100 К2: through the avatar menu
    await onLoginScreen(page); // S-01 step 6 (INV-68 К7): after "Изход"
    await page.goBack().catch(() => undefined);
    await onLoginScreen(page); // after "Назад"
  });
});
