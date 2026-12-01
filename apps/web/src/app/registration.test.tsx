// @vitest-environment jsdom
// INV-80: "Регистрацията създава кантора". This file: the screens of К1–К4, К8, К10–К12 and К15, the whole app (App)
// rendered in jsdom, with Supabase Auth and the api answered by MSW (the letter of Supabase Auth is never sent: "Готово
// е, когато": "писмото на Supabase Auth в тестовете е подменено"). The same behaviour against the real local stack (real
// Auth, the mailbox, the database) is in e2e/scenarios/inv80-kantora.spec.ts and the scenarios S-02 and S-18.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - the app reads VITE_API_URL, VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (as on main) and registers with
//   supabase-js `signUp` (POST /auth/v1/signup), sending the name typed into "Име" in the user's metadata (`data`);
// - on the login screen a link or button "Създай профил"; the registration form has fields labelled "Име", "Имейл",
//   "Парола" and the button "Създай профил" (INV-211 К1 renamed "Регистрация" and "Регистрирай се"); an error under a
//   field is tied to it with aria-describedby (ADR-001 §16);
// - GET /api/v1/me -> 200 { id, email, fullName, workspaces: [{ id, name, role }] } (ADR-002 §9: "потребителят,
//   канторите му и ролята във всяка"; ADR-001 §3: workspaceId comes from GET /me);
// - GET /api/v1/workspaces/{workspaceId} -> 200 { id, name, version, updatedAt };
//   PATCH /api/v1/workspaces/{workspaceId} with { name, version } -> 200 with the workspace and the next version;
//   400 VALIDATION_FAILED with details.fields; 409 VERSION_CONFLICT with details.current = the current workspace with
//   updatedAt and updatedBy { id, fullName } (ADR-002 §8; ADR-001 §11: "кой и кога го е променил");
// - the top bar is the page's banner; the screen "Кантора" opens from a link, button or menu item named "Кантора" (or
//   the "Кантора: …" in the top bar), and has the field "Име на кантората" and the button "Запиши".
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { dashboardOf } from '../shared/api/mocks/dashboard.mocks';
import { setupServer } from 'msw/node';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { Buffer } from 'node:buffer';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

// Addresses nobody really reaches: MSW answers them.
const SUPABASE_URL = 'https://invoicelyprobe80.supabase.co';
const SUPABASE_KEY = 'sb_publishable_invoicely_probe80_not_a_real_value'; // gitleaks:allow
// Not a Render-like address of the api: e2e/staging.test.mjs check 2c forbids one in apps/web/src.
const API_URL = 'https://api-probe80.invoicely-test.example.bg';

// Made-up people and workspaces (emails on .test, as in the doc "Регресионни сценарии (E2E)", "Данните").
const MARIA = {
  id: '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c80',
  fullName: 'Мария Тестова', // К1, the table "Име (регистрация)": "Мария Тестова"
  email: 'maria@kantora-test.test', // the table "Имейл (регистрация)": maria@kantora-test.test
  password: 'Zelena-Lipa-2026!',
};
const WORKSPACE_ID = '0193a2c4-7b1e-7c3d-9a40-1f2e3d4c5b80';

// Texts from the criteria, exactly as written there.
const T = {
  register: 'Създай профил', // К1; INV-211 К1 (was "Регистрация")
  registerSubmit: 'Създай профил', // К1; INV-211 К1 (was "Регистрирай се")
  name: 'Име', // the table: "Име (регистрация)"
  email: 'Имейл', // the table: "Имейл (регистрация)"; INV-68 К1
  password: 'Парола', // the table: "Парола (регистрация)"; INV-68 К1
  login: 'Вход', // INV-68 К1
  logout: 'Изход', // INV-68 К7
  sent: (email: string) => `Пратихме ти писмо на ${email}. Потвърди имейла и влез.`, // К1, К8
  required: 'Задължително поле', // К2, К11
  invalidEmail: 'Невалиден имейл', // К2
  min8: 'Поне 8 знака', // К2
  confirmFirst: 'Първо потвърди имейла си. Пратихме ти писмо.', // К3
  workspaceOf: (name: string) => `Кантора: ${name}`, // К4, К10, К15
  noCompanies: 'Още нямаш фирми', // К4
  firstCompany: 'Добави първата си фирма', // INV-211 К3: the first screen of a workspace without companies
  toDashboard: 'Към таблото', // INV-211 К5, К8
  workspaceScreen: 'Кантора', // "Какво правим": екран „Кантора“
  workspaceName: 'Име на кантората', // the table: "Име на кантората (екран „Кантора“)"
  save: 'Запиши', // S-02 step 6
  max200: 'До 200 знака', // К11
  conflict: 'Кантората е променена от Мария Тестова в 14:05. Твоите промени не са записани.', // К12
};
const NEW_NAME = 'Счетоводна кантора Тест'; // К10; the table "Име на кантората": "Счетоводна кантора Тест"

const WAIT = { timeout: 5_000 };

// ---------------------------------------------------------------------------------------------------------------
// Supabase Auth: accounts, the registration (with email confirmations on, as on staging) and the login.

const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const KID = 'invoicely-probe80-key-1';
const b64url = (v: unknown) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

interface AuthAccount {
  id: string;
  email: string;
  password: string;
  fullName: string;
  confirmed: boolean;
}

interface SignupBody {
  email?: string;
  password?: string;
  data?: Record<string, unknown>;
}

interface Workspace {
  id: string;
  name: string;
  version: number;
  updatedAt: string;
  updatedBy: { id: string; fullName: string };
}

interface PatchBody {
  name?: unknown;
  version?: unknown;
}

const state = {
  accounts: new Map<string, AuthAccount>(),
  signups: [] as SignupBody[],
  passwordLogins: 0,
  issued: new Map<string, string>(), // access token -> user id
  workspace: undefined as Workspace | undefined,
  patches: [] as PatchBody[],
};

function resetState(): void {
  state.accounts.clear();
  state.signups = [];
  state.passwordLogins = 0;
  state.issued.clear();
  state.workspace = undefined;
  state.patches = [];
}

function authUser(a: AuthAccount) {
  const at = '2026-11-30T08:00:00Z';
  return {
    id: a.id, aud: 'authenticated', role: 'authenticated', email: a.email, phone: '',
    email_confirmed_at: a.confirmed ? at : null, confirmed_at: a.confirmed ? at : null,
    confirmation_sent_at: at, app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { full_name: a.fullName }, identities: [], created_at: at, updated_at: at, is_anonymous: false,
  };
}

function session(a: AuthAccount) {
  const iat = Math.floor(Date.now() / 1000);
  const payload = {
    iss: `${SUPABASE_URL}/auth/v1`, sub: a.id, aud: 'authenticated', exp: iat + 3600, iat, email: a.email, phone: '',
    app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { full_name: a.fullName },
    role: 'authenticated', aal: 'aal1', amr: [{ method: 'password', timestamp: iat }], session_id: randomUUID(),
    is_anonymous: false,
  };
  const head = b64url({ alg: 'ES256', typ: 'JWT', kid: KID });
  const body = b64url(payload);
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' });
  const token = `${head}.${body}.${sig.toString('base64url')}`;
  state.issued.set(token, a.id);
  return { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: iat + 3600, refresh_token: `rt-${a.id}`, user: authUser(a) };
}

const authError = (status: number, code: string, message: string) =>
  HttpResponse.json({ code: status, error_code: code, msg: message }, { status });

const supabaseHandlers = [
  // К1, К8: with email confirmations on, a new email gets a user without a session; an email that already has an
  // account gets the same kind of answer (Supabase Auth does not tell whether the email exists; Agent notes).
  http.post(`${SUPABASE_URL}/auth/v1/signup`, async ({ request }) => {
    const body = (await request.json()) as SignupBody;
    state.signups.push(body);
    const email = String(body.email ?? '').toLowerCase();
    const existing = state.accounts.get(email);
    if (existing) return HttpResponse.json({ ...authUser({ ...existing, id: randomUUID(), confirmed: false }), identities: [] });
    const fullName = Object.values(body.data ?? {}).find((v): v is string => typeof v === 'string') ?? '';
    const a: AuthAccount = { id: randomUUID(), email, password: String(body.password ?? ''), fullName, confirmed: false };
    state.accounts.set(email, a);
    return HttpResponse.json({ ...authUser(a), identities: [{ id: a.id, provider: 'email' }] });
  }),
  http.post(`${SUPABASE_URL}/auth/v1/token`, async ({ request }) => {
    const grant = new URL(request.url).searchParams.get('grant_type');
    if (grant === 'refresh_token') {
      const body = (await request.json()) as { refresh_token?: string };
      const id = String(body.refresh_token ?? '').replace(/^rt-/, '');
      const a = [...state.accounts.values()].find((x) => x.id === id);
      return a ? HttpResponse.json(session(a)) : authError(400, 'refresh_token_not_found', 'Invalid Refresh Token');
    }
    state.passwordLogins += 1;
    const body = (await request.json()) as { email?: string; password?: string };
    const a = state.accounts.get(String(body.email ?? '').toLowerCase());
    if (!a || a.password !== body.password) return authError(400, 'invalid_credentials', 'Invalid login credentials');
    // К3: Supabase Auth refuses the login of an unconfirmed email with email_not_confirmed.
    if (!a.confirmed) return authError(400, 'email_not_confirmed', 'Email not confirmed');
    return HttpResponse.json(session(a));
  }),
  http.get(`${SUPABASE_URL}/auth/v1/user`, ({ request }) => {
    const token = (request.headers.get('authorization') ?? '').replace(/^Bearer /i, '');
    const id = state.issued.get(token);
    const a = [...state.accounts.values()].find((x) => x.id === id);
    return a ? HttpResponse.json(authUser(a)) : authError(401, 'bad_jwt', 'invalid JWT');
  }),
  http.post(`${SUPABASE_URL}/auth/v1/logout`, () => new HttpResponse(null, { status: 204 })),
  http.get(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`, () =>
    HttpResponse.json({ keys: [{ ...keys.publicKey.export({ format: 'jwk' }), kid: KID, alg: 'ES256', use: 'sig', key_ops: ['verify'] }] }),
  ),
];

// ---------------------------------------------------------------------------------------------------------------
// The api: GET /me and GET, PATCH /workspaces/{workspaceId} (ADR-002 §8, §9).

function userOf(request: Request): AuthAccount | undefined {
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer /i, '');
  const id = state.issued.get(token);
  return [...state.accounts.values()].find((x) => x.id === id);
}

const unauthenticated = () => HttpResponse.json({ error: { code: 'UNAUTHENTICATED', message: 'Нужен е вход' } }, { status: 401 });

function workspaceBody(w: Workspace) {
  return { id: w.id, name: w.name, version: w.version, updatedAt: w.updatedAt, updatedBy: w.updatedBy };
}

const apiHandlers = [
  http.get(`${API_URL}/api/v1/me`, ({ request }) => {
    const a = userOf(request);
    if (!a || !state.workspace) return unauthenticated();
    return HttpResponse.json({
      id: a.id, email: a.email, fullName: a.fullName,
      workspaces: [{ id: state.workspace.id, name: state.workspace.name, role: 'workspace_owner' }],
    });
  }),
  // INV-82 К14 (ADR-001 §8): the list on "/" comes from the dashboard of the workspace; a new workspace has no companies
  // (`companies.items` of ADR-001 §8), which is what INV-80 К4 shows as "Още нямаш фирми".
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/dashboard`, ({ request, params }) => {
    if (!userOf(request) || !state.workspace) return unauthenticated();
    if (params['workspaceId'] !== state.workspace.id) {
      return HttpResponse.json({ error: { code: 'FORBIDDEN', message: 'Нямаш достъп' } }, { status: 403 });
    }
    return HttpResponse.json(dashboardOf([]));
  }),
  // INV-87: "/" also reads the requests to move a company into the workspace; a new workspace has none.
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/transfers`, ({ request }) => {
    if (!userOf(request) || !state.workspace) return unauthenticated();
    return HttpResponse.json({ items: [], nextCursor: null });
  }),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId`, ({ request, params }) => {
    if (!userOf(request) || !state.workspace) return unauthenticated();
    if (params['workspaceId'] !== state.workspace.id) {
      return HttpResponse.json({ error: { code: 'FORBIDDEN', message: 'Нямаш достъп' } }, { status: 403 });
    }
    return HttpResponse.json(workspaceBody(state.workspace));
  }),
  http.patch(`${API_URL}/api/v1/workspaces/:workspaceId`, async ({ request, params }) => {
    const a = userOf(request);
    const w = state.workspace;
    if (!a || !w) return unauthenticated();
    if (params['workspaceId'] !== w.id) return HttpResponse.json({ error: { code: 'FORBIDDEN', message: 'Нямаш достъп' } }, { status: 403 });
    const body = (await request.json()) as PatchBody;
    state.patches.push(body);
    const name = typeof body.name === 'string' ? body.name : '';
    // The rules of the table "Име на кантората": задължително, до 200 знака (the api checks them too).
    const fieldError = name.trim() === '' ? T.required : name.length > 200 ? T.max200 : undefined;
    if (fieldError) {
      return HttpResponse.json(
        { error: { code: 'VALIDATION_FAILED', message: 'Има грешки във формата', details: { fields: [{ path: 'name', code: 'INVALID', message: fieldError }] } } },
        { status: 400 },
      );
    }
    if (body.version !== w.version) {
      return HttpResponse.json(
        { error: { code: 'VERSION_CONFLICT', message: 'Записът е променен', details: { current: workspaceBody(w) } } },
        { status: 409 },
      );
    }
    state.workspace = { ...w, name, version: w.version + 1, updatedAt: new Date().toISOString(), updatedBy: { id: a.id, fullName: a.fullName } };
    return HttpResponse.json(workspaceBody(state.workspace));
  }),
];

const server = setupServer(...supabaseHandlers, ...apiHandlers);

// ---------------------------------------------------------------------------------------------------------------

beforeAll(() => {
  vi.stubEnv('VITE_API_URL', API_URL);
  vi.stubEnv('VITE_SUPABASE_URL', SUPABASE_URL);
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', SUPABASE_KEY);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', SUPABASE_KEY);
  server.listen();
});

afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  resetState();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  cleanup();
});

// A fresh app, as after opening or reloading the page: new modules (router, cache, Supabase client), the same
// localStorage (the session) and the same address.
async function openApp(): Promise<void> {
  cleanup();
  vi.resetModules();
  const { App } = await import('./app');
  const app: ReactElement = <App />;
  render(app);
}

function confirmedAccount(workspaceName = MARIA.fullName): AuthAccount {
  const a: AuthAccount = { id: MARIA.id, email: MARIA.email, password: MARIA.password, fullName: MARIA.fullName, confirmed: true };
  state.accounts.set(a.email, a);
  state.workspace = {
    id: WORKSPACE_ID, name: workspaceName, version: 1, updatedAt: '2026-11-30T08:00:00.000Z',
    updatedBy: { id: a.id, fullName: a.fullName },
  };
  return a;
}

function field(label: string): HTMLInputElement {
  const el = screen.getByLabelText(label, { exact: true, selector: 'input' });
  if (!(el instanceof HTMLInputElement)) throw new Error(`"${label}" is not an input`);
  return el;
}

function type(label: string, value: string): void {
  fireEvent.change(field(label), { target: { value } });
}

function button(name: string): HTMLElement {
  return screen.getByRole('button', { name, exact: true } as { name: string });
}

async function openRegistration(): Promise<void> {
  await waitFor(() => expect(screen.getByRole('button', { name: T.login })).toBeTruthy(), WAIT); // the login of INV-68
  const link = screen.queryAllByRole('link', { name: T.register })[0] ?? screen.queryAllByRole('button', { name: T.register })[0];
  if (!link) throw new Error(`no link or button "${T.register}" on the login screen (К1)`);
  fireEvent.click(link);
  await waitFor(() => expect(field(T.name)).toBeTruthy(), WAIT);
}

async function register(name: string, email: string, password: string): Promise<void> {
  type(T.name, name);
  type(T.email, email);
  type(T.password, password);
  await act(async () => {
    fireEvent.click(button(T.registerSubmit));
  });
}

// The text of the elements the field's aria-describedby points to (ADR-001 §16: "грешката е свързана с полето").
function describedText(el: HTMLElement): string {
  const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
}

async function errorUnder(label: string, text: string): Promise<void> {
  await waitFor(() => expect(describedText(field(label))).toContain(text), WAIT);
  expect(field(label).getAttribute('aria-invalid')).toBe('true');
}

const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

// INV-109 К21, К24: „Кантора: {име}“ is a row of the menu of the avatar, not a pill of the top bar. Opens the menu,
// waits for the row, closes the menu. As the scenarios do (e2e/support/registration.ts), it first waits for the screen:
// a screen that comes after the login takes the focus to its field, and an open menu closes when the focus leaves it.
async function topBarShows(text: string): Promise<void> {
  await waitFor(() => expect(screen.getByRole('banner').querySelector('[aria-haspopup="menu"]')).not.toBeNull(), WAIT);
  // As a person: first the screen under the top bar, then the menu of the avatar.
  await waitFor(() => expect(within(screen.getByRole('main')).getAllByRole('heading', { level: 1 }).length).toBeGreaterThan(0), WAIT);
  expect(squash(screen.getByRole('banner').textContent)).not.toContain(text);
  await waitFor(() => {
    const trigger = screen.getByRole('banner').querySelector<HTMLElement>('[aria-haspopup="menu"]');
    if (trigger === null) throw new Error('no menu of the avatar');
    if (screen.queryByRole('menu') === null) fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const menu = screen.getByRole('menu');
    expect(within(menu).queryAllByRole('menuitem').map((e) => squash(e.textContent))).toContain(text);
  }, WAIT);
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull(), WAIT);
}

async function logIn(email: string, password: string): Promise<void> {
  await waitFor(() => expect(field(T.email)).toBeTruthy(), WAIT);
  type(T.email, email);
  type(T.password, password);
  await act(async () => {
    fireEvent.click(button(T.login));
  });
}

async function openWorkspaceScreen(): Promise<void> {
  const exact =
    screen.queryAllByRole('link', { name: T.workspaceScreen }).find((e) => squash(e.textContent) === T.workspaceScreen) ??
    screen.queryAllByRole('button', { name: T.workspaceScreen }).find((e) => squash(e.textContent) === T.workspaceScreen);
  if (exact) {
    fireEvent.click(exact);
  } else {
    // An item of the avatar menu (INV-100 К2) or the "Кантора: …" of the top bar.
    const menu = screen.getByRole('banner').querySelector('[aria-haspopup="menu"]');
    let item: HTMLElement | undefined;
    if (menu instanceof HTMLElement) {
      fireEvent.keyDown(menu, { key: 'ArrowDown' }); // opens the menu of Radix (INV-109 К21: „Кантора: …“ is in it)
      item = await waitFor(() => {
        const found = screen.queryAllByRole('menuitem').find((e) => squash(e.textContent).startsWith(T.workspaceScreen));
        if (!found) throw new Error('no menu item "Кантора"');
        return found;
      }, WAIT).catch(() => undefined);
    }
    item ??= screen.queryAllByRole('link').find((e) => squash(e.textContent).startsWith(`${T.workspaceScreen}:`));
    if (!item) throw new Error(`no way to the screen "${T.workspaceScreen}" (Какво правим: екран „Кантора“)`);
    fireEvent.click(item);
  }
  await waitFor(() => expect(field(T.workspaceName)).toBeTruthy(), WAIT);
}

async function loggedInAsMaria(workspaceName = MARIA.fullName): Promise<void> {
  confirmedAccount(workspaceName);
  await openApp();
  await logIn(MARIA.email, MARIA.password);
  await topBarShows(T.workspaceOf(workspaceName));
}

// ---------------------------------------------------------------------------------------------------------------

describe('INV-80: registration and the workspace in the web app', { timeout: 30_000 }, () => {
  // К1 -----------------------------------------------------------------------------------------------------------
  test('К1: "Създай профил" with "Мария Тестова", a new email and an 8+ character password shows "Пратихме ти писмо на {имейл}. Потвърди имейла и влез."', async () => {
    await openApp();
    await openRegistration();
    await register(MARIA.fullName, MARIA.email, MARIA.password);
    await waitFor(() => expect(screen.getByText(T.sent(MARIA.email))).toBeTruthy(), WAIT); // К1
    expect(state.signups).toHaveLength(1); // the registration went to Supabase Auth once ("Какво правим")
    expect(state.signups[0]?.email).toBe(MARIA.email);
    // "Какво правим": the name becomes the name of the workspace, so it goes with the registration.
    expect(Object.values(state.signups[0]?.data ?? {})).toContain(MARIA.fullName);
  });

  // К2 -----------------------------------------------------------------------------------------------------------
  test('К2: empty fields show "Задължително поле" under each and nothing is sent', async () => {
    await openApp();
    await openRegistration();
    await act(async () => {
      fireEvent.click(button(T.registerSubmit));
    });
    await errorUnder(T.name, T.required); // К2
    await errorUnder(T.email, T.required); // К2
    await errorUnder(T.password, T.required); // К2
    expect(state.signups).toHaveLength(0); // К2: "нищо не се праща"
  });

  test('К2: an email without "@" shows "Невалиден имейл" under the email and nothing is sent', async () => {
    await openApp();
    await openRegistration();
    await register(MARIA.fullName, 'maria.kantora-test.test', MARIA.password);
    await errorUnder(T.email, T.invalidEmail); // К2
    expect(state.signups).toHaveLength(0); // К2
  });

  test('К2: a 7 character password shows "Поне 8 знака" under the password and nothing is sent', async () => {
    await openApp();
    await openRegistration();
    await register(MARIA.fullName, MARIA.email, 'Lipa-26'); // S-02 step 1: "парола от 7 знака"
    await errorUnder(T.password, T.min8); // К2
    expect(state.signups).toHaveLength(0); // К2
  });

  test('К2: an 8 character password is enough (the table: "поне 8 знака")', async () => {
    await openApp();
    await openRegistration();
    await register(MARIA.fullName, MARIA.email, 'Lipa-262'); // S-02 step 2: "парола от 8 знака"
    await waitFor(() => expect(screen.getByText(T.sent(MARIA.email))).toBeTruthy(), WAIT); // К1
    expect(screen.queryByText(T.min8)).toBeNull();
  });

  // К3 -----------------------------------------------------------------------------------------------------------
  test('К3: a login before the email is confirmed shows "Първо потвърди имейла си. Пратихме ти писмо." and does not log in', async () => {
    // Registered (К1), the letter not opened yet.
    state.accounts.set(MARIA.email, { id: MARIA.id, email: MARIA.email, password: MARIA.password, fullName: MARIA.fullName, confirmed: false });
    await openApp();
    await logIn(MARIA.email, MARIA.password);
    await waitFor(() => expect(screen.getByText(T.confirmFirst)).toBeTruthy(), WAIT); // К3
    expect(state.passwordLogins).toBe(1); // the login was really tried
    expect(screen.queryByText(T.noCompanies)).toBeNull(); // К3: "не влизам"
    expect(field(T.email)).toBeTruthy(); // still on the login
  });

  // К4 -----------------------------------------------------------------------------------------------------------
  // INV-211 К3, К8: a workspace without companies opens on "Добави първата си фирма"; "Към таблото" leads to the
  // dashboard with "Още нямаш фирми".
  test('К4: after the confirmation and the login the top bar shows "Кантора: Мария Тестова"; after "Добави първата си фирма" and "Към таблото", "Още нямаш фирми"', async () => {
    await loggedInAsMaria();
    await topBarShows(T.workspaceOf('Мария Тестова')); // К4
    await waitFor(() => expect(screen.getByRole('heading', { name: T.firstCompany })).toBeTruthy(), WAIT); // INV-211 К3
    fireEvent.click(screen.getByRole('link', { name: T.toDashboard })); // INV-211 К8
    await waitFor(() => expect(screen.getByText(T.noCompanies)).toBeTruthy(), WAIT); // К4
  });

  // К8 -----------------------------------------------------------------------------------------------------------
  test('К8: a registration with an email that already has an account shows the same "Пратихме ти писмо…"', async () => {
    confirmedAccount();
    await openApp();
    await openRegistration();
    await register('Мария Тестова', MARIA.email, 'Druga-Parola-2026');
    await waitFor(() => expect(screen.getByText(T.sent(MARIA.email))).toBeTruthy(), WAIT); // К8: "виждам същото"
    expect(state.accounts.size).toBe(1); // К8: no second account (Supabase Auth's side, as faked here)
  });

  // К10 ----------------------------------------------------------------------------------------------------------
  test('К10: renaming the workspace to "Счетоводна кантора Тест" shows the new name in the top bar, also after a reload', async () => {
    await loggedInAsMaria();
    await openWorkspaceScreen();
    expect(field(T.workspaceName).value).toBe('Мария Тестова'); // the current name
    type(T.workspaceName, NEW_NAME);
    await act(async () => {
      fireEvent.click(button(T.save));
    });
    await topBarShows(T.workspaceOf(NEW_NAME)); // К10: "горе е новото име"
    expect(state.patches).toHaveLength(1);
    expect(state.patches[0]).toMatchObject({ name: NEW_NAME, version: 1 }); // ADR-002 §8: the version the user saw
    expect(state.workspace?.name).toBe(NEW_NAME);
    await openApp(); // К10: "и след презареждане"
    await topBarShows(T.workspaceOf(NEW_NAME));
  });

  test('К10: a name of exactly 200 characters is saved (the table: "до 200 знака")', async () => {
    const name200 = 'Счетоводна кантора Тест '.repeat(9).slice(0, 200);
    expect(name200).toHaveLength(200);
    await loggedInAsMaria();
    await openWorkspaceScreen();
    type(T.workspaceName, name200);
    await act(async () => {
      fireEvent.click(button(T.save));
    });
    await waitFor(() => expect(state.workspace?.name).toBe(name200), WAIT);
    expect(screen.queryByText(T.max200)).toBeNull();
  });

  // К11 ----------------------------------------------------------------------------------------------------------
  test('К11: saving an empty workspace name shows "Задължително поле" and the name does not change', async () => {
    await loggedInAsMaria();
    await openWorkspaceScreen();
    type(T.workspaceName, '');
    await act(async () => {
      fireEvent.click(button(T.save));
    });
    await errorUnder(T.workspaceName, T.required); // К11
    expect(state.workspace?.name).toBe('Мария Тестова'); // К11: "името не се сменя"
    await topBarShows(T.workspaceOf('Мария Тестова'));
  });

  test('К11: saving a workspace name of 201 characters shows "До 200 знака" and the name does not change', async () => {
    const name201 = 'Счетоводна кантора Тест '.repeat(9).slice(0, 201);
    expect(name201).toHaveLength(201);
    await loggedInAsMaria();
    await openWorkspaceScreen();
    type(T.workspaceName, name201);
    await act(async () => {
      fireEvent.click(button(T.save));
    });
    await errorUnder(T.workspaceName, T.max200); // К11
    expect(state.workspace?.name).toBe('Мария Тестова'); // К11: "името не се сменя"
    await topBarShows(T.workspaceOf('Мария Тестова'));
  });

  // К12 ----------------------------------------------------------------------------------------------------------
  test('К12: a save over a name changed in another tab gets 409 VERSION_CONFLICT, shows "Кантората е променена от Мария Тестова в 14:05. Твоите промени не са записани." and keeps the other name', async () => {
    const OTHER_NAME = 'Кантора Тестова и партньори';
    await loggedInAsMaria();
    await openWorkspaceScreen();
    // Meanwhile Мария renames it in another tab at 14:05 Sofia time (12:05 UTC on 30.11.2026, EET = UTC+2).
    const w = state.workspace;
    if (!w) throw new Error('no workspace');
    state.workspace = { ...w, name: OTHER_NAME, version: w.version + 1, updatedAt: '2026-11-30T12:05:00.000Z', updatedBy: { id: MARIA.id, fullName: MARIA.fullName } };
    type(T.workspaceName, NEW_NAME);
    await act(async () => {
      fireEvent.click(button(T.save));
    });
    await waitFor(() => expect(squash(document.body.textContent)).toContain(T.conflict), WAIT); // К12
    expect(state.patches[0]).toMatchObject({ name: NEW_NAME, version: 1 }); // the stale version went out
    await new Promise((r) => setTimeout(r, 300));
    expect(state.workspace?.name).toBe(OTHER_NAME); // К12: "другото име не се губи"
    expect(state.patches.filter((p) => p.version === 2)).toHaveLength(0); // not written over without the user
  });

  // К15 ----------------------------------------------------------------------------------------------------------
  test('К15: the test account of INV-68 sees "Кантора: Тестова кантора" in the top bar', async () => {
    await loggedInAsMaria('Тестова кантора');
    await topBarShows(T.workspaceOf('Тестова кантора')); // К15
  });
});
