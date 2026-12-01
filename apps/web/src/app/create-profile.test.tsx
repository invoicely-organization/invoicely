// @vitest-environment jsdom
// INV-211 "Вход и първи вход: „Създай профил“ и „Добави първата си фирма“": К1, К2 and К10 on the login and the
// registration, the whole app (App) rendered in jsdom without a session; the request to Supabase Auth is the mock of
// shared/auth (`signUp`). The same against the real local stack (the real Auth, the mailbox, the places on the screen)
// is in e2e/scenarios/inv211-parvi-vhod.spec.ts; К3–К7 and К11 are in screens/first-company/first-company-screen.test.tsx.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const signUp = vi.fn(async () => ({ kind: 'sent' as const }));

vi.mock('../shared/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../shared/auth')>();
  return { ...actual, hasSession: async () => false, accessToken: async () => null, sessionEmail: async () => null, signUp };
});

// Texts of the task, exactly as written there.
const T = {
  createProfile: 'Създай профил', // К1, К10: the link of the login, the title and the button of the registration
  login: 'Вход', // К10: the title and the button of the login
  email: 'Имейл', // К10
  password: 'Парола', // К10
  name: 'Име', // К10
  toLogin: 'Имам акаунт: към входа', // К10
  product: 'Invoicely', // К10: the logo
  sent: (email: string) => `Пратихме ти писмо на ${email}. Потвърди имейла и влез.`, // К2
  min8: 'Поне 8 знака', // К2
  oldLink: 'Регистрация', // К1: "„Регистрация“ и „Регистрирай се“ ги няма никъде"
  oldSubmit: 'Регистрирай се', // К1
};

// К2: "Мария Тестова", a new email, a password of 8 characters (made up).
const MARIA = { name: 'Мария Тестова', email: 'maria.nova@kantora-test.test', password: 'Lipa-262' };

const WAIT = { timeout: 5_000 };
// The whole app is rendered and imported anew for every test, as in the other tests of the whole app
// (first-company-screen.test.tsx, the describe blocks of numbering and registration): 30 s per test, not vitest's 5 s,
// which a busy machine runs past while it imports the app (INV-90: the top bar holds the switcher of the firm now).
vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  signUp.mockClear();
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

async function openApp(path: string): Promise<void> {
  cleanup();
  window.history.replaceState(null, '', path);
  vi.resetModules();
  const { App } = await import('./app');
  const app: ReactElement = <App />;
  render(app);
}

async function onLogin(): Promise<void> {
  await screen.findByRole('heading', { level: 1, name: T.login }, WAIT);
}

async function openRegistration(): Promise<void> {
  await openApp('/login');
  await onLogin();
  fireEvent.click(screen.getByRole('link', { name: T.createProfile }));
  await screen.findByRole('heading', { level: 1, name: T.createProfile }, WAIT);
}

function type(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label, { selector: 'input' }), { target: { value } });
}

async function register(password: string): Promise<void> {
  type(T.name, MARIA.name);
  type(T.email, MARIA.email);
  type(T.password, password);
  fireEvent.click(screen.getByRole('button', { name: T.createProfile }));
}

const classes = (el: Element) => el.className.split(/\s+/);

// The buttons of the page that carry the main colour (the token `primary`, shared/ui/button `default`).
function orange(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('main button, main a')].filter((el) => classes(el).includes('bg-primary'));
}

// The string literals of every texts.ts of apps/web/src (ADR-001 §14: the texts of the screens are there).
function textsOfTheApp(): string {
  const src = join(dirname(fileURLToPath(import.meta.url)), '..');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === 'texts.ts') files.push(p);
    }
  };
  walk(src);
  return files.map((f) => readFileSync(f, 'utf8')).join('\n');
}

// The frame of К10: on the grey canvas only the logo, no menu and no avatar.
function expectOnlyTheLogoOnTop(): void {
  const banner = screen.getByRole('banner');
  expect(banner.textContent?.trim()).toBe(T.product);
  expect(banner.querySelectorAll('button, a, [aria-haspopup]')).toHaveLength(0);
  expect(screen.queryByRole('button', { name: 'Профил' })).toBeNull();
}

test('К1: on the login the link to the registration is "Създай профил"; it opens the screen with the title "Създай профил" and the button "Създай профил"', async () => {
  await openApp('/login');
  await onLogin();
  const link = screen.getByRole('link', { name: T.createProfile });
  expect(screen.queryByText(T.oldLink)).toBeNull();
  fireEvent.click(link);
  await screen.findByRole('heading', { level: 1, name: T.createProfile }, WAIT);
  expect(window.location.pathname).toBe('/register');
  expect(screen.getByRole('button', { name: T.createProfile })).toBeTruthy();
  expect(screen.queryByText(T.oldLink)).toBeNull();
  expect(screen.queryByText(T.oldSubmit)).toBeNull();
});

test('К1: "Регистрация" and "Регистрирай се" are nowhere in the texts of the app', () => {
  const texts = textsOfTheApp();
  for (const old of [T.oldLink, T.oldSubmit]) {
    expect(texts).not.toMatch(new RegExp(`(['"\`])${old}\\1`));
  }
  expect(texts).toMatch(new RegExp(`(['"\`])${T.createProfile}\\1`));
});

test('К2: "Мария Тестова", a new email and a password of 8 characters with "Създай профил" show "Пратихме ти писмо на {имейл}. Потвърди имейла и влез."', async () => {
  await openRegistration();
  await register(MARIA.password);
  await screen.findByText(T.sent(MARIA.email), undefined, WAIT);
  expect(signUp).toHaveBeenCalledTimes(1);
  expect(signUp.mock.calls[0]).toEqual([MARIA.name, MARIA.email, MARIA.password, undefined]);
});

test('К2: a password of 7 characters shows "Поне 8 знака" and nothing is sent', async () => {
  await openRegistration();
  await register('Lipa-26');
  const password = screen.getByLabelText(T.password, { selector: 'input' });
  await waitFor(() => expect(password.getAttribute('aria-invalid')).toBe('true'), WAIT);
  const ids = (password.getAttribute('aria-describedby') ?? '').split(/\s+/);
  expect(ids.map((id) => document.getElementById(id)?.textContent).join(' ')).toContain(T.min8); // under the field
  await new Promise((r) => setTimeout(r, 200));
  expect(signUp).not.toHaveBeenCalled(); // "нищо не се праща"
  expect(screen.queryByText(T.sent(MARIA.email))).toBeNull();
});

test('К10: the login is the logo alone on top, and in the middle one card with the title "Вход", "Имейл", "Парола", one orange "Вход" of the full width and under it "Създай профил"', async () => {
  await openApp('/login');
  await onLogin();
  expectOnlyTheLogoOnTop();
  const main = screen.getByRole('main');
  const cards = main.querySelectorAll('[data-slot="card"]');
  expect(cards).toHaveLength(1); // one white card
  const card = within(cards[0] as HTMLElement);
  expect(card.getByRole('heading', { level: 1 }).textContent).toBe(T.login);
  expect(card.getByLabelText(T.email, { selector: 'input' })).toBeTruthy();
  expect(card.getByLabelText(T.password, { selector: 'input' })).toBeTruthy();
  const submit = card.getByRole('button', { name: T.login });
  expect(orange()).toEqual([submit]); // one orange button
  expect(classes(submit)).toContain('w-full'); // of the full width
  const link = card.getByRole('link', { name: T.createProfile });
  expect(submit.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // under the button
  expect(classes(link)).not.toContain('bg-primary');
});

test('К10: "Създай профил" is the same card: the title, "Име", "Имейл", "Парола", one orange "Създай профил" and under it "Имам акаунт: към входа"', async () => {
  await openRegistration();
  expectOnlyTheLogoOnTop();
  const main = screen.getByRole('main');
  const cards = main.querySelectorAll('[data-slot="card"]');
  expect(cards).toHaveLength(1);
  const card = within(cards[0] as HTMLElement);
  expect(card.getByRole('heading', { level: 1 }).textContent).toBe(T.createProfile);
  const fields = [T.name, T.email, T.password].map((label) => card.getByLabelText(label, { selector: 'input' }));
  expect(fields[0]?.compareDocumentPosition(fields[1] as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING); // in this order
  expect(fields[1]?.compareDocumentPosition(fields[2] as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  const submit = card.getByRole('button', { name: T.createProfile });
  expect(orange()).toEqual([submit]);
  expect(classes(submit)).toContain('w-full');
  const link = card.getByRole('link', { name: T.toLogin });
  expect(submit.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
