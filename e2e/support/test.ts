// INV-94: the `test` every scenario imports. Its fixtures:
// - every test, on the local stack: the browser may reach only the stack; a request elsewhere is stopped and the test
//   fails with that address (К7); the browser clock starts at the api's time and runs on (К10);
// - on failure: the address of the page goes into the output and the report (К3);
// - `account`: the account a scenario logs in with: a fresh workspace locally (seed "Тестова кантора"), the test account
//   on staging (STAGING_TEST_EMAIL, STAGING_TEST_PASSWORD);
// - `kantora`, `mail`, `audit`, `clock`: the helpers of К8, К9, К12 and К10, local stack only.
import { test as base, expect, type Page } from '@playwright/test';
import process from 'node:process';
import { auditRows, type AuditRow } from './audit';
import { apiNow, stackClock, type Clock } from './clock';
import { isLocal, isStackAddress } from './env';
import { freshKantora, type LoginCredentials, type Kantora, type KantoraOptions } from './kantora';
import { confirmationLink } from './mail';

export { expect };

interface Fixtures {
  stackGuard: void;
  account: LoginCredentials;
  kantora: (options?: KantoraOptions) => Promise<Kantora>;
  mail: { confirmationLink: (email: string, timeoutMs?: number) => Promise<string> };
  audit: { rows: (workspaceId: string) => Promise<AuditRow[]> };
  clock: Clock;
}

function localOnly(what: string): void {
  if (!isLocal) throw new Error(`${what} exists only on the local stack (pnpm e2e), not against staging`);
}

export const test = base.extend<Fixtures>({
  stackGuard: [
    async ({ page }, use, testInfo) => {
      const outside: string[] = [];
      if (isLocal) {
        await page.context().route('**/*', async (route) => {
          const url = route.request().url();
          if (isStackAddress(url)) return route.fallback();
          if (!outside.includes(url)) outside.push(url);
          return route.abort('blockedbyclient');
        });
        await page.clock.install({ time: await apiNow() });
      }
      await use();
      if (testInfo.status !== testInfo.expectedStatus) {
        let url = '';
        try {
          url = page.url();
        } catch {
          // the page is already closed
        }
        if (url) {
          process.stderr.write(`Адрес на страницата: ${url}\n`);
          await testInfo.attach('адрес на страницата', { body: url, contentType: 'text/plain' });
        }
      }
      if (outside.length > 0) {
        throw new Error(`Заявка извън локалния стек, спряна: ${outside.join(', ')}`);
      }
    },
    { auto: true },
  ],

  account: async ({ kantora }, use) => {
    if (isLocal) {
      const k = await kantora({ name: 'Тестова кантора', fullName: 'Елица Тестова', emailLocal: 'elitsa' });
      await use({ email: k.email, password: k.password });
      return;
    }
    const email = process.env.STAGING_TEST_EMAIL ?? '';
    const password = process.env.STAGING_TEST_PASSWORD ?? '';
    if (email === '' || password === '') throw new Error('STAGING_TEST_EMAIL and STAGING_TEST_PASSWORD are not set');
    await use({ email, password });
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright reads the fixtures a function needs from its destructuring
  kantora: async ({}, use) => {
    await use(async (options) => {
      localOnly('A fresh workspace');
      return freshKantora(options);
    });
  },

  // eslint-disable-next-line no-empty-pattern -- as above
  mail: async ({}, use) => {
    await use({
      confirmationLink: (email, timeoutMs) => {
        localOnly('The mailbox');
        return confirmationLink(email, timeoutMs);
      },
    });
  },

  // eslint-disable-next-line no-empty-pattern -- as above
  audit: async ({}, use) => {
    await use({
      rows: (workspaceId) => {
        localOnly('The audit from the database');
        return auditRows(workspaceId);
      },
    });
  },

  clock: async ({ page }, use) => {
    localOnly('The stack clock');
    await use(stackClock(page));
  },
});

// The login screen of INV-68 К1.
export const T = {
  email: 'Имейл',
  password: 'Парола',
  login: 'Вход',
  logout: 'Изход',
  required: 'Задължително поле',
  wrongCredentials: 'Грешен имейл или парола',
} as const;

export function loginForm(page: Page) {
  return {
    email: page.getByLabel(T.email, { exact: true }),
    password: page.getByLabel(T.password, { exact: true }),
    login: page.getByRole('button', { name: T.login, exact: true }),
    logout: page.getByText(T.logout, { exact: true }),
  };
}

// INV-100 К2: "Изход" is an item of the avatar menu in the top bar (a menu trigger, aria-haspopup="menu"), as in
// e2e/login.test.mjs on main. Logged in: "Изход" or the avatar menu that holds it is on the page.
export function avatarMenu(page: Page) {
  return page.getByRole('banner').locator('[aria-haspopup="menu"]');
}

export function loggedIn(page: Page) {
  return loginForm(page).logout.or(avatarMenu(page)).first();
}

// "Изход": open the avatar menu, then choose "Изход" (or click it directly if it is on the page). As a person does, it
// first waits for the screen under the top bar to show its title: a screen that comes takes the focus to its field
// (INV-210 К11; INV-211 К3: "Добави първата си фирма" right after the login), and an open menu closes when the focus
// leaves it.
export async function logOut(page: Page): Promise<void> {
  const direct = loginForm(page).logout;
  if (await direct.first().isVisible()) {
    await direct.first().click();
    return;
  }
  await expect(page.getByRole('main').getByRole('heading', { level: 1 }).first()).toBeVisible();
  await avatarMenu(page).first().click();
  await page.getByRole('menuitem', { name: T.logout, exact: true }).click();
}

export async function logIn(page: Page, account: LoginCredentials): Promise<void> {
  const f = loginForm(page);
  await f.email.fill(account.email);
  await f.password.fill(account.password);
  await f.login.click();
}
