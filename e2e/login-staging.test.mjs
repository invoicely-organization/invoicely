// INV-68: the E2E test of login and logout on staging (К11), and the steps of "Как проверявам на staging".
// К11: "Когато STAGING_TEST_EMAIL и STAGING_TEST_PASSWORD са в средата, тогава E2E тестът минава К1, К3, К5 и К7. Когато
// ги няма, тестът се прескача сам и CI е зелен."
// Agent notes: the email and the password come only from the env (~/.invoicely/staging-test.env on the runner's
// machine), never from the repo, Linear or CI. This file never prints them.
// The staging web address is the one in README "Staging"; STAGING_WEB_URL overrides it.
// Needs `playwright` (or `@playwright/test`) with Chromium, only when the account is in the env.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const EMAIL = process.env.STAGING_TEST_EMAIL ?? '';
const PASSWORD = process.env.STAGING_TEST_PASSWORD ?? '';
const HAVE_ACCOUNT = EMAIL !== '' && PASSWORD !== '';
const SKIP = HAVE_ACCOUNT ? false : 'STAGING_TEST_EMAIL and STAGING_TEST_PASSWORD are not set (К11: the test skips itself)';
// README "Staging": "web: https://invoicely-web.onrender.com"
const WEB = (process.env.STAGING_WEB_URL ?? 'https://invoicely-web.onrender.com').replace(/\/$/, '');

const WRONG_PASSWORD = `${PASSWORD}-greshna`;
const UNKNOWN_EMAIL = 'nyama.takav.akaunt.inv68@kantora-stoyanovi.bg';

const T = {
  email: 'Имейл', // К1
  password: 'Парола', // К1
  login: 'Вход', // К1
  logout: 'Изход', // К7
  noCompanies: 'Още нямаш фирми', // К5
  wrongCredentials: 'Грешен имейл или парола', // К3
};

// The api on Render's free plan sleeps and its first answer takes about a minute (README "Staging").
const WAIT = 90_000;

async function loadPlaywright() {
  for (const name of ['playwright', '@playwright/test']) {
    try {
      const mod = await import(name);
      const chromium = mod.chromium ?? mod.default?.chromium;
      if (chromium) return chromium;
    } catch (e) {
      if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e;
    }
  }
  assert.fail('Playwright is not installed: add `playwright` as a root devDependency');
}

// The skip is on each test, so the summary counts every skipped check (К11), and the hook does nothing without the account.
describe('К11: login and logout on staging with the test account', () => {
  let browser;

  before(async () => {
    if (!HAVE_ACCOUNT) return;
    browser = await (await loadPlaywright()).launch();
  });

  after(async () => {
    await browser?.close();
  });

  async function open(path = '/') {
    const context = await browser.newContext({ locale: 'bg-BG', timezoneId: 'Europe/Sofia' });
    const page = await context.newPage();
    await page.goto(`${WEB}${path}`, { timeout: WAIT });
    return { context, page };
  }

  const loc = (page) => ({
    email: page.getByLabel(T.email, { exact: true }),
    password: page.getByLabel(T.password, { exact: true }),
    login: page.getByRole('button', { name: T.login, exact: true }),
    logout: page.getByText(T.logout, { exact: true }),
    noCompanies: page.getByText(T.noCompanies),
  });

  async function seen(locator, what) {
    try {
      await locator.first().waitFor({ state: 'visible', timeout: WAIT });
    } catch {
      assert.fail(`not visible on staging: ${what}`);
    }
  }

  async function notSeen(locator, what) {
    const n = await locator.count();
    for (let i = 0; i < n; i += 1) assert.equal(await locator.nth(i).isVisible(), false, `visible but should not be: ${what}`);
  }

  async function onLoginScreen(page, why) {
    const l = loc(page);
    await seen(l.email, `field "${T.email}" (${why})`);
    await seen(l.password, `field "${T.password}" (${why})`);
    await seen(l.login, `button "${T.login}" (${why})`);
    await notSeen(l.noCompanies, `"${T.noCompanies}" (${why})`);
  }

  async function logIn(page, email, password) {
    const l = loc(page);
    await seen(l.email, `field "${T.email}"`);
    await l.email.fill(email);
    await l.password.fill(password);
    await l.login.click();
  }

  // INV-100 К2: "Изход" moved into the menu of the avatar in the top bar (a Radix menu trigger, aria-haspopup="menu").
  // The INV-68 behaviour is the same: after login "Изход" is reachable, and it leads to the login.
  const avatarMenu = (page) => page.getByRole('banner').locator('[aria-haspopup="menu"]');

  async function onCompanyList(page, why) {
    const l = loc(page);
    await seen(l.noCompanies, `"${T.noCompanies}" (${why})`);
    await seen(l.logout.or(avatarMenu(page)), `"${T.logout}" or the avatar menu with it (${why})`);
    await notSeen(l.email, `field "${T.email}" (${why})`);
  }

  async function logOut(page) {
    const direct = loc(page).logout.first();
    if (await direct.isVisible()) return direct.click();
    await avatarMenu(page).first().click();
    await page.getByRole('menuitem', { name: T.logout, exact: true }).click();
  }

  // Step 1 of "Как проверявам на staging".
  test('К11/К1: staging without login shows the login screen with "Имейл", "Парола" and "Вход"', { skip: SKIP, timeout: 180_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await onLoginScreen(page, 'К1');
    } finally {
      await context.close();
    }
  });

  // Step 2.
  test('К11/К3: the test account email with a wrong password shows "Грешен имейл или парола" and stays on the login', { skip: SKIP, timeout: 180_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page, EMAIL, WRONG_PASSWORD);
      await seen(page.getByText(T.wrongCredentials), `"${T.wrongCredentials}" (К3)`);
      await onLoginScreen(page, 'К3: "оставам на входа"');
    } finally {
      await context.close();
    }
  });

  test('К11/К3: an email without an account shows the same "Грешен имейл или парола"', { skip: SKIP, timeout: 180_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page, UNKNOWN_EMAIL, WRONG_PASSWORD);
      await seen(page.getByText(T.wrongCredentials), `"${T.wrongCredentials}" for an email without an account (К3)`);
      await onLoginScreen(page, 'К3');
    } finally {
      await context.close();
    }
  });

  // Step 3.
  test('К11/К5: login with the test account lands on / with "Още нямаш фирми", and a reload keeps it (К6)', { skip: SKIP, timeout: 240_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page, EMAIL, PASSWORD);
      await onCompanyList(page, 'К5');
      assert.equal(new URL(page.url()).pathname, '/'); // К5: "тогава съм на /"
      await page.reload({ timeout: WAIT });
      await onCompanyList(page, 'К6: after a reload'); // К6: "оставам влязъл"
    } finally {
      await context.close();
    }
  });

  // Step 4.
  test('К11/К7: "Изход" leads to the login; Back and / show the login, not the list', { skip: SKIP, timeout: 240_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page, EMAIL, PASSWORD);
      await onCompanyList(page, 'К7: before "Изход"');
      await logOut(page);
      await onLoginScreen(page, 'К7: after "Изход"');
      await page.goBack().catch(() => {});
      await sleep(1000);
      await onLoginScreen(page, 'К7: after Back');
      await page.goto(`${WEB}/`, { timeout: WAIT });
      await onLoginScreen(page, 'К7: after opening /');
    } finally {
      await context.close();
    }
  });

  // "Готово е, когато": "Имейлът и паролата му са само в ~/.invoicely/staging-test.env ... а в repo-то ... ги няма."
  test('done: the test account email and password are not in any file of the repo', { skip: SKIP }, () => {
    const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
    const hits = [];
    for (const rel of files) {
      const f = join(root, rel);
      if (!existsSync(f) || !statSync(f).isFile() || statSync(f).size > 5_000_000) continue;
      const text = readFileSync(f, 'utf8');
      if (text.includes(EMAIL) || text.includes(PASSWORD)) hits.push(rel);
    }
    assert.deepEqual(hits, [], `files that hold the test account email or password: ${hits.join(', ')}`);
  });
});
