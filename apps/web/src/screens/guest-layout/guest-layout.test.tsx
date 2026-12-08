// @vitest-environment jsdom
// INV-217 К8 and К9 on the screens before the login: „Вход“ and „Създай профил“ show on top on the left the logo of the
// frame after the login (components/logo: the white pill with the two squares and „Invoicely“), and it is not a link;
// each screen has one h1, its title. The whole app (App) is rendered in jsdom without a session. The same in a real
// browser, with the look of the logo against the one after the login, is in e2e/scenarios/inv217-gotovi-ekrani.spec.ts.
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('../../helpers/auth/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../helpers/auth/auth')>();
  return { ...actual, hasSession: async () => false, accessToken: async () => null, sessionEmail: async () => null };
});

// Texts of the task, exactly as written there.
const T = {
  product: 'Invoicely', // К8
  login: 'Вход', // the table: the title in the card (INV-211)
  createProfile: 'Създай профил', // the table: the title in the card (INV-211)
};

const WAIT = { timeout: 5_000 };

afterEach(() => {
  cleanup();
});

async function openApp(path: string, title: string): Promise<void> {
  cleanup();
  window.history.replaceState(null, '', path);
  vi.resetModules();
  const { App } = await import('../../app/app');
  const app: ReactElement = <App />;
  render(app);
  await screen.findByRole('heading', { level: 1, name: title }, WAIT);
}

// К8: the logo is the shared Logo, as after the login: a pill with the mark (two squares, decoration only) and the
// name; not a link and not in one, so Tab does not stop on it.
function expectTheLogo(): void {
  const banner = screen.getByRole('banner');
  const name = within(banner).getByText(T.product, { exact: true });
  const logo = name.closest('[data-slot="logo"]');
  expect(logo).not.toBeNull(); // the shared logo (components/logo), the one of the frame after the login
  expect(logo?.closest('a')).toBeNull(); // К8: "но не е връзка"
  expect(banner.querySelectorAll('a, button')).toHaveLength(0);
  const mark = logo?.querySelector('[aria-hidden="true"]');
  expect(mark?.children).toHaveLength(2); // К8: "хапчето с двата квадрата"
  expect(logo?.textContent).toBe(T.product); // a screen reader reads only the name
}

// The first test of the file loads the whole app: more time than the default 5 s on a busy machine.
const SLOW = { timeout: 30_000 };

test('К8, К9: „Вход“ shows on top the logo with the two squares and „Invoicely“, not a link; one h1, „Вход“', SLOW, async () => {
  await openApp('/login', T.login);
  expectTheLogo();
  expect([...document.querySelectorAll('h1')].map((h) => h.textContent)).toEqual([T.login]); // К9
});

test('К8, К9: „Създай профил“ shows the same logo, not a link; one h1, „Създай профил“', SLOW, async () => {
  await openApp('/register', T.createProfile);
  expectTheLogo();
  expect([...document.querySelectorAll('h1')].map((h) => h.textContent)).toEqual([T.createProfile]); // К9
});
