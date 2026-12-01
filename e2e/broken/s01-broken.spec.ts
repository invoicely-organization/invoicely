// INV-94 К3, К4: a deliberately broken copy of S-01, outside e2e/scenarios/, so it never runs in a normal `pnpm e2e`.
// e2e/framework.test.mjs runs it with E2E_SCENARIOS_DIR=e2e/broken and checks what the failure prints and saves.
// Step 3 expects a text the login never shows, so the run must fail at "S-01, стъпка 3".
import { expect, loginForm, logIn, test } from '../support/test';
import { web } from '../support/env';

// Made up for К3; the screen shows "Грешен имейл или парола" (INV-68 К3), never this.
const NEVER_SHOWN = 'Нарочно счупена стъпка за К3: такъв текст няма';

test('S-01 Вход, грешна парола и изход (нарочно счупен за К3)', async ({ page, account }) => {
  const f = loginForm(page);
  await test.step('1. Отварям / без вход', async () => {
    await page.goto(web('/'));
    await expect(f.login).toBeVisible();
  });
  await test.step('2. „Вход“ с празни полета', async () => {
    await f.login.click();
  });
  await test.step('3. Грешна парола', async () => {
    await logIn(page, { email: account.email, password: `${account.password}-greshna` });
    await expect(page.getByText(NEVER_SHOWN)).toBeVisible({ timeout: 5_000 });
  });
});
