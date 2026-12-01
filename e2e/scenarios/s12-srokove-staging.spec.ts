// S-12 Сроковете и „Провери сега“ на staging (doc "Регресионни сценарии (E2E)"; INV-86 К16). @smoke: locally the seed
// "Тестова кантора" gets Фирма А ЕООД through the api; on staging it is the seed of the test account. It only reads,
// except „Провери сега“, which changes nothing but the time of the last check; no dates are checked against fixed values.
import type { Page } from '@playwright/test';
import { expect, logIn, test } from '../support/test';
import { apiUrl, isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { createCompany, FIRMA_A, workspaceIdOf } from '../support/companies';
import { D, whileRefreshHeld } from '../support/deadlines';
import { CARD_URL, companyIdFromUrl } from '../support/companies';

// "Последна проверка: 30.11.2026, 14:05" as the instant it names, Sofia time.
function lastCheckAt(text: string): Date | null {
  const m = /Последна проверка: (\d{2})\.(\d{2})\.(\d{4}), (\d{2}):(\d{2})/.exec(text);
  if (m === null) return null;
  const [, dd, mm, yyyy, hh, mi] = m;
  const local = `${yyyy}-${mm}-${dd}T${hh}:${mi}:00`;
  for (const offsetH of [2, 3]) {
    const d = new Date(new Date(`${local}Z`).getTime() - offsetH * 3_600_000);
    const shown = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .format(d)
      .replace(' ', 'T');
    if (shown === local) return d;
  }
  return null;
}

// The time of the api: the clock of the test stack where it exists (locally, and when e2e/framework/staging.spec.ts runs
// this scenario against the local stack); on staging that route is 404 and the api keeps the real time.
async function serverNow(): Promise<Date> {
  const res = await fetch(`${apiUrl()}/api/v1/test/clock`).catch(() => null);
  if (res?.status === 200) {
    const body = (await res.json()) as { now?: unknown };
    if (typeof body.now === 'string') return new Date(body.now);
  }
  return new Date();
}

async function lastCheck(page: Page): Promise<Date | null> {
  const text = await page.getByText(D.lastCheck).first().textContent();
  return lastCheckAt(text ?? '');
}

test('S-12 Сроковете и „Провери сега“ на staging', { tag: '@smoke' }, async ({ page, account }) => {
  test.setTimeout(150_000);
  let companyId = '';
  if (isLocal) {
    const token = await accessToken(account.email, account.password);
    await createCompany(token, await workspaceIdOf(token), FIRMA_A); // the doc's seed "Тестова кантора"
  }

  await test.step('1. Влизам и отварям „Срокове“ на Фирма А ЕООД: поне един срок „… за ММ.ГГГГ, до ДД.ММ.ГГГГ“', async () => {
    await page.goto(web('/'));
    await logIn(page, account);
    await page.getByText('Фирма А ЕООД').first().click();
    await expect(page).toHaveURL(CARD_URL);
    companyId = companyIdFromUrl(page.url());
    await page.getByRole('link', { name: D.deadlines, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: D.deadlines, exact: true })).toBeVisible();
    await expect(page.getByText(/ за \d{2}\.\d{4}$/).first()).toBeVisible({ timeout: 60_000 }); // INV-86 К1
    await expect(page.getByText(/^до \d{2}\.\d{2}\.\d{4}/).first()).toBeVisible(); // К1
  });

  await test.step('2. „Напомняния“: редове с „напомняне“', async () => {
    await expect(page.getByText(D.reminders, { exact: true })).toBeVisible(); // К7
    await expect(page.getByText(D.reminder, { exact: true }).first()).toBeVisible(); // К7
  });

  await test.step('3. „Провери сега“: неактивен, докато върви; до 60 секунди „Последна проверка“ е с днешната дата и час не по-ранен от натискането', async () => {
    const button = page.getByRole('button', { name: D.check, exact: true });
    await expect(button).toBeEnabled({ timeout: 60_000 });
    const pressedAt = await serverNow();
    const floor = new Date(Math.floor(pressedAt.getTime() / 60_000) * 60_000); // the screen shows minutes
    // Locally the refresh takes milliseconds: the test holds it (the state row of the company) while it looks at the
    // button. On staging it takes seconds and is not held.
    const press = async (): Promise<void> => {
      await button.click();
      await expect(button).toBeDisabled(); // К12 "неактивен, докато върви"
    };
    await (isLocal ? whileRefreshHeld(companyId, press) : press());
    // The toast comes when the refresh is done; "до 60 секунди" (staging may be slow, and here other scenarios load the
    // background jobs of the stack at the same time).
    await expect(page.getByText(D.checked, { exact: true })).toBeVisible({ timeout: 60_000 }); // К25
    await expect.poll(async () => (await lastCheck(page))?.getTime() ?? 0, { timeout: 10_000 }).toBeGreaterThanOrEqual(floor.getTime()); // К11
  });

  // The checks that „Провери сега“ also starts end with a refresh of their own (ADR-011; К11: "Часът ... се сменя при
  // всяко завършено опресняване, автоматично или от бутона"), so after the reload the time is the new one or a later one.
  await test.step('4. Презареждам: „Последна проверка“ е новият час или по-късен', async () => {
    const shown = (await lastCheck(page))?.getTime() ?? 0;
    expect(shown).toBeGreaterThan(0);
    await page.reload();
    await expect.poll(async () => (await lastCheck(page))?.getTime() ?? 0).toBeGreaterThanOrEqual(shown); // К11
  });
});
