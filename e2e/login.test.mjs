// INV-68: login and the empty company list. This file: К1–К9 in a real browser (Playwright, ADR-001 §18 "Потоци:
// вход"), against the built web, with Supabase Auth and the api answered by the test; and К11's "the staging E2E skips
// itself without the account" (the staging E2E itself is e2e/login-staging.test.mjs).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - `playwright` (or `@playwright/test`) is a root devDependency and Chromium is installed for it before `pnpm test`
//   runs these tests (for example `playwright install chromium` in the root test script);
// - the web reads the Supabase project address from VITE_SUPABASE_URL and its public key from VITE_SUPABASE_ANON_KEY
//   or VITE_SUPABASE_PUBLISHABLE_KEY, and logs in with supabase-js (ADR-001 §2: Supabase only in shared/auth). The test
//   sets all three at build time and answers Supabase's Auth endpoints (/auth/v1/*) as Supabase does;
// - the screens: fields labelled "Имейл" and "Парола", a button "Вход"; after login "Още нямаш фирми" and "Изход".
// The web is built into a temp folder (so it never races the other e2e files that build apps/web/dist) and served by
// `vite preview`, which returns index.html for any path, like Render's SPA rewrite.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const webDir = join(root, 'apps/web');

// Addresses the browser never really reaches: the test answers them.
const SUPABASE_URL = 'https://invoicelyprobe68.supabase.co';
const SUPABASE_KEY = 'sb_publishable_invoicely_probe68_not_a_real_key';
const API_URL = 'https://invoicely-api-probe68.example.bg';

// The made-up accountant account (Agent notes: "счетоводител, измислени данни").
const ACCOUNT = { id: '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d', email: 'maria.georgieva@kantora-stoyanovi.bg', password: 'Zelena-Lipa-2026!' };
const WRONG_PASSWORD = 'Zelena-Lipa-2025?';
const UNKNOWN_EMAIL = 'nyama.takav.akaunt@kantora-stoyanovi.bg';
const EMAIL_WITHOUT_AT = 'maria.georgieva.kantora-stoyanovi.bg';
// К2: "друг адрес на продукта"; a company address of ADR-001 §3 with search params of ADR-001 §9.
const OTHER_ADDRESS = '/c/0193a2c4-7b1e-7c3d-9a40-1f2e3d4c5b6a/documents?status=review&vatPeriod=2026-10';

// Texts from the criteria.
const T = {
  email: 'Имейл', // К1
  password: 'Парола', // К1
  login: 'Вход', // К1
  logout: 'Изход', // "Какво правим": "Горе е „Изход“"; К7
  noCompanies: 'Още нямаш фирми', // К5; ADR-001 §13
  wrongCredentials: 'Грешен имейл или парола', // К3
  required: 'Задължително поле', // К4
  invalidEmail: 'Невалиден имейл', // К4
  authDown: 'Входът не работи в момента. Опитай пак.', // К9
};

const WAIT = 15_000;

// ---------------------------------------------------------------------------------------------------------------
// Supabase Auth as the browser sees it: a real ES256 JWT, sessions, the JWKS, logout.

const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const KID = 'invoicely-probe68-key-1';
const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

function accessToken() {
  const iat = Math.floor(Date.now() / 1000);
  const payload = {
    iss: `${SUPABASE_URL}/auth/v1`, sub: ACCOUNT.id, aud: 'authenticated', exp: iat + 3600, iat, email: ACCOUNT.email,
    phone: '', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, role: 'authenticated',
    aal: 'aal1', amr: [{ method: 'password', timestamp: iat }], session_id: randomUUID(), is_anonymous: false,
  };
  const head = b64url({ alg: 'ES256', typ: 'JWT', kid: KID });
  const body = b64url(payload);
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' });
  return { token: `${head}.${body}.${sig.toString('base64url')}`, iat };
}

const user = {
  id: ACCOUNT.id, aud: 'authenticated', role: 'authenticated', email: ACCOUNT.email,
  email_confirmed_at: '2026-11-20T09:00:00Z', phone: '', confirmed_at: '2026-11-20T09:00:00Z',
  last_sign_in_at: '2026-11-30T08:00:00Z', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {},
  identities: [], created_at: '2026-11-20T09:00:00Z', updated_at: '2026-11-30T08:00:00Z', is_anonymous: false,
};

function session() {
  const { token, iat } = accessToken();
  return { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: iat + 3600, refresh_token: `rt-${randomUUID()}`, user };
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'access-control-expose-headers': '*',
};

// One fake Supabase and api per browser context. `mode` says how the password login answers.
function fakeBackend() {
  const state = { mode: 'normal', delayMs: 0, passwordLogins: 0, issued: new Set() };

  const json = (route, status, body, extra = {}) =>
    route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json', ...extra }, body: JSON.stringify(body) });

  async function supabase(route) {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const versioned = Boolean(req.headers()['x-supabase-api-version']);
    const invalid = () =>
      versioned
        ? json(route, 400, { code: 'invalid_credentials', message: 'Invalid login credentials' }, { 'x-supabase-api-version': '2024-01-01' })
        : json(route, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });

    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      state.passwordLogins += 1;
      if (state.delayMs) await sleep(state.delayMs);
      if (state.mode === 'abort-failed') return route.abort('failed');
      if (state.mode === 'abort-timedout') return route.abort('timedout');
      if (state.mode === 'gateway-timeout') return route.fulfill({ status: 504, headers: CORS, body: 'upstream request timeout' });
      let body = {};
      try {
        body = JSON.parse(req.postData() ?? '{}');
      } catch {
        return invalid();
      }
      if (body.email !== ACCOUNT.email || body.password !== ACCOUNT.password) return invalid();
      const s = session();
      state.issued.add(s.access_token);
      return json(route, 200, s);
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      const s = session();
      state.issued.add(s.access_token);
      return json(route, 200, s);
    }
    if (url.pathname === '/auth/v1/user') {
      const token = (req.headers()['authorization'] ?? '').replace(/^Bearer /i, '');
      return state.issued.has(token) ? json(route, 200, user) : json(route, 401, { code: 'bad_jwt', message: 'invalid JWT' });
    }
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: CORS });
    if (url.pathname === '/auth/v1/.well-known/jwks.json') {
      const jwk = keys.publicKey.export({ format: 'jwk' });
      return json(route, 200, { keys: [{ ...jwk, kid: KID, alg: 'ES256', use: 'sig', key_ops: ['verify'] }] });
    }
    return json(route, 404, { code: 'not_found', message: 'not found' });
  }

  async function api(route) {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const token = (req.headers()['authorization'] ?? '').replace(/^Bearer /i, '');
    if (url.pathname === '/api/v1/me') {
      // К10 and Agent notes: GET /api/v1/me with the id and the email; 401 without the login's token.
      return state.issued.has(token)
        ? json(route, 200, { id: ACCOUNT.id, email: ACCOUNT.email })
        : json(route, 401, { error: { code: 'UNAUTHENTICATED', message: 'Нужен е вход' } });
    }
    return json(route, 404, { error: { code: 'NOT_FOUND', message: 'Няма такъв адрес' } });
  }

  return { state, supabase, api };
}

// ---------------------------------------------------------------------------------------------------------------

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
  assert.fail('Playwright is not installed: add `playwright` as a root devDependency (ADR-001 §18: Playwright for the login flow)');
}

async function freePort() {
  return new Promise((res, rej) => {
    const srv = createNetServer();
    srv.once('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => res(port));
    });
  });
}

describe('К1–К9: the login screen and the empty company list in a browser', () => {
  let browser;
  let preview;
  let base;
  let outDir;
  let out = '';

  before(async () => {
    outDir = mkdtempSync(join(tmpdir(), 'invoicely-inv68-web-'));
    execFileSync('pnpm', ['exec', 'vite', 'build', '--outDir', outDir, '--emptyOutDir'], {
      cwd: webDir,
      env: {
        ...process.env,
        VITE_API_URL: API_URL,
        VITE_SUPABASE_URL: SUPABASE_URL,
        VITE_SUPABASE_ANON_KEY: SUPABASE_KEY,
        VITE_SUPABASE_PUBLISHABLE_KEY: SUPABASE_KEY,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 300_000,
    });
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    preview = spawn('pnpm', ['exec', 'vite', 'preview', '--outDir', outDir, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
      cwd: webDir,
      detached: true,
      env: { ...process.env, NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    preview.stdout.on('data', (d) => (out += d));
    preview.stderr.on('data', (d) => (out += d));
    const deadline = Date.now() + 60_000;
    let up = false;
    while (Date.now() < deadline && preview.exitCode === null && !up) {
      try {
        up = (await fetch(`${base}/`)).ok;
      } catch {
        await sleep(300);
      }
    }
    assert.ok(up, `vite preview did not serve the web on ${base}; it printed:\n${out.slice(-3000)}`);
    const chromium = await loadPlaywright();
    browser = await chromium.launch();
  }, { timeout: 400_000 });

  after(async () => {
    await browser?.close();
    if (preview) {
      try {
        process.kill(-preview.pid, 'SIGTERM');
      } catch {
        // already gone
      }
    }
    if (outDir) rmSync(outDir, { recursive: true, force: true });
  });

  async function open(path = '/') {
    const context = await browser.newContext({ locale: 'bg-BG', timezoneId: 'Europe/Sofia' });
    const backend = fakeBackend();
    await context.route(`${SUPABASE_URL}/**`, backend.supabase);
    await context.route(`${API_URL}/**`, backend.api);
    const page = await context.newPage();
    await page.goto(`${base}${path}`);
    return { context, page, backend };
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
      assert.fail(`not visible: ${what}`);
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

  async function logIn(page, email = ACCOUNT.email, password = ACCOUNT.password) {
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

  const pathOf = (page) => {
    const u = new URL(page.url());
    return `${u.pathname}${u.search}`;
  };

  // К1 -----------------------------------------------------------------------------------------------------------
  test('К1: without login, / shows the login screen with "Имейл", "Парола" and "Вход"', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await onLoginScreen(page, 'К1: "Когато отворя staging без вход, тогава виждам екрана за вход"');
    } finally {
      await context.close();
    }
  });

  test('К1: the login screen has no role choice (v1: accountant only)', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await onLoginScreen(page, 'К1');
      // "Какво правим": "Само ролята счетоводител (v1): на входа няма избор на роля."
      assert.equal(await page.getByRole('combobox').count(), 0, 'the login screen has a select (role choice?)');
      assert.equal(await page.getByRole('radio').count(), 0, 'the login screen has radio buttons (role choice?)');
      await notSeen(page.getByText(/роля/i), 'a role choice on the login screen');
    } finally {
      await context.close();
    }
  });

  // К2 -----------------------------------------------------------------------------------------------------------
  test('К2: without login another product address shows the login, and after login it returns to the same address', { timeout: 60_000 }, async () => {
    const { context, page } = await open(OTHER_ADDRESS);
    try {
      await onLoginScreen(page, 'К2: "без вход отворя друг адрес на продукта, тогава виждам екрана за вход"');
      await logIn(page);
      await page.waitForURL((u) => `${u.pathname}${u.search}` === OTHER_ADDRESS, { timeout: WAIT }).catch(() => {});
      assert.equal(pathOf(page), OTHER_ADDRESS); // К2: "след вход се връщам на същия адрес"
      await notSeen(loc(page).email, 'the login form after login (К2)');
    } finally {
      await context.close();
    }
  });

  // К3 -----------------------------------------------------------------------------------------------------------
  test('К3: the test account email with a wrong password shows "Грешен имейл или парола" and stays on the login', { timeout: 60_000 }, async () => {
    const { context, page, backend } = await open('/');
    try {
      await logIn(page, ACCOUNT.email, WRONG_PASSWORD);
      await seen(page.getByText(T.wrongCredentials), `"${T.wrongCredentials}" (К3)`);
      await onLoginScreen(page, 'К3: "оставам на входа"');
      assert.equal(backend.state.passwordLogins, 1); // the login was really tried once
    } finally {
      await context.close();
    }
  });

  test('К3: an email without an account shows the same "Грешен имейл или парола" and stays on the login', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page, UNKNOWN_EMAIL, ACCOUNT.password);
      // К3: "Същият текст излиза и за имейл, който няма акаунт"; Agent notes: the text does not say if the email exists
      await seen(page.getByText(T.wrongCredentials), `"${T.wrongCredentials}" for an email without an account (К3)`);
      await onLoginScreen(page, 'К3');
    } finally {
      await context.close();
    }
  });

  // К4 -----------------------------------------------------------------------------------------------------------
  async function belowField(page, field, text, why) {
    const msg = page.getByText(text, { exact: true });
    await seen(msg, `"${text}" (${why})`);
    const f = await field.boundingBox();
    const m = await msg.first().boundingBox();
    assert.ok(f && m, `no box for the field or for "${text}"`);
    assert.ok(m.y >= f.y + f.height - 1, `"${text}" is not under the field (${why}): field ends at ${f.y + f.height}, text starts at ${m.y}`);
  }

  test('К4: "Вход" with an empty email shows "Задължително поле" under it and sends no login request', { timeout: 60_000 }, async () => {
    const { context, page, backend } = await open('/');
    try {
      const l = loc(page);
      await seen(l.email, `field "${T.email}"`);
      await l.password.fill(ACCOUNT.password);
      await l.login.click();
      await belowField(page, l.email, T.required, 'К4: empty email');
      await sleep(500);
      assert.equal(backend.state.passwordLogins, 0); // К4: "Заявка за вход не се праща"
    } finally {
      await context.close();
    }
  });

  test('К4: "Вход" with an empty password shows "Задължително поле" under it and sends no login request', { timeout: 60_000 }, async () => {
    const { context, page, backend } = await open('/');
    try {
      const l = loc(page);
      await seen(l.email, `field "${T.email}"`);
      await l.email.fill(ACCOUNT.email);
      await l.login.click();
      await belowField(page, l.password, T.required, 'К4: empty password');
      await sleep(500);
      assert.equal(backend.state.passwordLogins, 0); // К4: "Заявка за вход не се праща"
    } finally {
      await context.close();
    }
  });

  test('К4: "Вход" with both fields empty shows "Задължително поле" under each and sends no login request', { timeout: 60_000 }, async () => {
    const { context, page, backend } = await open('/');
    try {
      const l = loc(page);
      await seen(l.login, `button "${T.login}"`);
      await l.login.click();
      await seen(page.getByText(T.required, { exact: true }), `"${T.required}" (К4)`);
      assert.equal(await page.getByText(T.required, { exact: true }).count(), 2); // К4: under each empty field
      await sleep(500);
      assert.equal(backend.state.passwordLogins, 0); // К4: "Заявка за вход не се праща"
    } finally {
      await context.close();
    }
  });

  test('К4: an email without "@" shows "Невалиден имейл" under it and sends no login request', { timeout: 60_000 }, async () => {
    const { context, page, backend } = await open('/');
    try {
      const l = loc(page);
      await seen(l.email, `field "${T.email}"`);
      await l.email.fill(EMAIL_WITHOUT_AT);
      await l.password.fill(ACCOUNT.password);
      await l.login.click();
      await belowField(page, l.email, T.invalidEmail, 'К4: email without @');
      await sleep(500);
      assert.equal(backend.state.passwordLogins, 0); // К4: "Заявка за вход не се праща"
    } finally {
      await context.close();
    }
  });

  // К5 -----------------------------------------------------------------------------------------------------------
  test('К5: login with the test account lands on / with the empty company list and "Още нямаш фирми"', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page);
      await onCompanyList(page, 'К5');
      assert.equal(new URL(page.url()).pathname, '/'); // К5: "тогава съм на /"
    } finally {
      await context.close();
    }
  });

  // К6 -----------------------------------------------------------------------------------------------------------
  test('К6: after login a reload keeps the user logged in', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page);
      await onCompanyList(page, 'К6: before the reload');
      await page.reload();
      await onCompanyList(page, 'К6: "след вход презаредя страницата, тогава оставам влязъл"');
      assert.equal(new URL(page.url()).pathname, '/'); // К5, К6
    } finally {
      await context.close();
    }
  });

  // К7 -----------------------------------------------------------------------------------------------------------
  test('К7: "Изход" leads to the login screen', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page);
      await onCompanyList(page, 'К7: before "Изход"');
      await logOut(page);
      await onLoginScreen(page, 'К7: "Когато натисна „Изход“, тогава съм на екрана за вход"');
    } finally {
      await context.close();
    }
  });

  test('К7: after "Изход", opening / shows the login, not the list', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page);
      await onCompanyList(page, 'К7: before "Изход"');
      await logOut(page);
      await onLoginScreen(page, 'К7: after "Изход"');
      await page.goto(`${base}/`);
      await onLoginScreen(page, 'К7: "Ако после отворя / ... пак виждам входа, а не списъка"');
    } finally {
      await context.close();
    }
  });

  test('К7: after "Изход", the browser Back shows the login, not the list', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page);
      await onCompanyList(page, 'К7: before "Изход"');
      await logOut(page);
      await onLoginScreen(page, 'К7: after "Изход"');
      await page.goBack().catch(() => {});
      await sleep(500);
      await onLoginScreen(page, 'К7: "или натисна „Назад“ в браузъра, пак виждам входа, а не списъка"');
    } finally {
      await context.close();
    }
  });

  // К8 -----------------------------------------------------------------------------------------------------------
  test('К8: "Вход" clicked twice quickly sends one login request and logs in once, without an error', { timeout: 60_000 }, async () => {
    const { context, page, backend } = await open('/');
    try {
      backend.state.delayMs = 800; // the first request is still in flight when the second click comes
      const l = loc(page);
      await seen(l.email, `field "${T.email}"`);
      await l.email.fill(ACCOUNT.email);
      await l.password.fill(ACCOUNT.password);
      await l.login.dblclick();
      await onCompanyList(page, 'К8: "влизам веднъж"');
      await sleep(1000);
      assert.equal(backend.state.passwordLogins, 1); // К8: "се праща една заявка"
      await notSeen(page.getByText(T.wrongCredentials), `"${T.wrongCredentials}" (К8: "без грешка")`);
      await notSeen(page.getByText(T.authDown), `"${T.authDown}" (К8: "без грешка")`);
    } finally {
      await context.close();
    }
  });

  // К9 -----------------------------------------------------------------------------------------------------------
  for (const [mode, how] of [
    ['abort-failed', 'the network fails'],
    ['abort-timedout', 'the request to Supabase Auth times out'],
    ['gateway-timeout', 'Supabase Auth does not answer (504 from the gateway)'],
  ]) {
    test(`К9: when ${how}, "Входът не работи в момента. Опитай пак." shows and a retry logs in`, { timeout: 60_000 }, async () => {
      const { context, page, backend } = await open('/');
      try {
        backend.state.mode = mode;
        await logIn(page);
        // К9: "Когато Supabase Auth не отговори или мрежата падне, тогава виждам „Входът не работи в момента. Опитай пак.“"
        await seen(page.getByText(T.authDown), `"${T.authDown}" (К9: ${how})`);
        await notSeen(page.getByText(T.wrongCredentials), `"${T.wrongCredentials}" (К9: not a credentials error)`);
        await onLoginScreen(page, 'К9: still on the login');
        backend.state.mode = 'normal';
        const l = loc(page);
        if ((await l.password.inputValue()) === '') await l.password.fill(ACCOUNT.password);
        if ((await l.email.inputValue()) === '') await l.email.fill(ACCOUNT.email);
        await l.login.click();
        await onCompanyList(page, 'К9: "и мога да опитам пак"');
      } finally {
        await context.close();
      }
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// К11: "Когато ги няма, тестът се прескача сам и CI е зелен."

test('К11: without STAGING_TEST_EMAIL and STAGING_TEST_PASSWORD the staging E2E skips itself and exits green', { timeout: 120_000 }, () => {
  const env = { ...process.env };
  delete env.STAGING_TEST_EMAIL;
  delete env.STAGING_TEST_PASSWORD;
  delete env.NODE_TEST_CONTEXT; // a run of its own, not a file of this run
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', join(root, 'e2e/login-staging.test.mjs')], {
    cwd: root,
    env,
    encoding: 'utf8',
    timeout: 110_000,
  });
  const outText = `${r.stdout}\n${r.stderr}`;
  assert.equal(r.status, 0, `the staging E2E exited ${r.status} without the account:\n${outText.slice(-3000)}`); // К11: "CI е зелен"
  const skipped = Number(/# skipped (\d+)/.exec(outText)?.[1] ?? 0);
  const passed = Number(/# pass (\d+)/.exec(outText)?.[1] ?? 0);
  const failed = Number(/# fail (\d+)/.exec(outText)?.[1] ?? -1);
  assert.equal(failed, 0, outText.slice(-3000)); // К11: "CI е зелен"
  assert.ok(skipped >= 4, `expected the К1, К3, К5 and К7 staging tests skipped, got ${skipped} skipped`); // К11: "тестът се прескача сам"
  assert.equal(passed, 0, 'a staging test passed without the account, so it did not really skip'); // К11
});
