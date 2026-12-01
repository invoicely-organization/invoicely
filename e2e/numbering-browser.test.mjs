// INV-161 К11: the screen "Номерация" and its dialog with the keyboard only, in a real browser (Playwright, ADR-001
// §16, §18): the focus is visible at every stop, the dialog keeps the focus and gives it back, and axe finds no
// violation rated "serious" or "critical". The behaviour of К1–К10 is tested in jsdom next to the screen
// (apps/web/src/screens/numbering/numbering-screen.test.tsx).
//
// The web is built into a temp folder and served by `vite preview` (as in e2e/login.test.mjs); Supabase Auth and the
// api are answered by the test through Playwright's routing. The test opens /c/{companyId}/numbering, logs in on the
// login screen (INV-68 К2: back to the same address) and walks the screen.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - the route /c/$companyId/numbering of the logged-in app shows the screen; each sequence is a section named after its
//   label ("Фактури и известия", ...), with one text field and the button "Задай" while its start number is not set;
// - the dialog has role "dialog" or "alertdialog" with the buttons "Задай" and "Откажи";
// - axe runs from `@axe-core/playwright` (a root devDependency since INV-100).
// The functions passed to page.evaluate run in the browser, where these globals exist:
/* global document, getComputedStyle */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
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
const WAIT = 15_000;

// Addresses the browser never really reaches: the test answers them.
const SUPABASE_URL = 'https://invoicelyprobe161.supabase.co';
const SUPABASE_KEY = 'sb_publishable_invoicely_probe161_not_a_real_value'; // gitleaks:allow
const API_URL = 'https://invoicely-api-probe161.example.bg';

// A made-up accountant and company.
const ACCOUNT = { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e03', email: 'elitsa.marinova@kantora-stoyanovi.bg', password: 'Zelena-Lipa-2026!' };
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e63';
const SCREEN = `/c/${COMPANY_ID}/numbering`; // "Какво правим": `/c/$companyId/numbering`

const T = {
  email: 'Имейл', // INV-68 К1
  password: 'Парола', // INV-68 К1
  login: 'Вход', // INV-68 К1
  invoice: 'Фактури и известия', // "Какво правим"
  set: 'Задай', // К3
  cancel: 'Откажи', // К3
  invalid: 'Номерът е от 1 до 10 цифри и е по-голям от 0', // К2
  dialogFirst: 'Началният номер се задава веднъж и после не се сменя.', // К3
  next150: 'Следващ номер: 0000000150', // К4
};

// ---------------------------------------------------------------------------------------------------------------
// Supabase Auth and the api, as the browser sees them.

const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const KID = 'invoicely-probe161-key-1';
const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

const user = {
  id: ACCOUNT.id, aud: 'authenticated', role: 'authenticated', email: ACCOUNT.email,
  email_confirmed_at: '2026-11-20T09:00:00Z', phone: '', confirmed_at: '2026-11-20T09:00:00Z',
  last_sign_in_at: '2026-12-01T08:00:00Z', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {},
  identities: [], created_at: '2026-11-20T09:00:00Z', updated_at: '2026-12-01T08:00:00Z', is_anonymous: false,
};

function session() {
  const iat = Math.floor(Date.now() / 1000);
  const payload = {
    iss: `${SUPABASE_URL}/auth/v1`, sub: ACCOUNT.id, aud: 'authenticated', exp: iat + 3600, iat, email: ACCOUNT.email,
    phone: '', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, role: 'authenticated',
    aal: 'aal1', amr: [{ method: 'password', timestamp: iat }], session_id: randomUUID(), is_anonymous: false,
  };
  const head = b64url({ alg: 'ES256', typ: 'JWT', kid: KID });
  const body = b64url(payload);
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' });
  const token = `${head}.${body}.${sig.toString('base64url')}`;
  return { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: iat + 3600, refresh_token: `rt-${randomUUID()}`, user };
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'access-control-expose-headers': '*',
};

const unset = (kind) => ({ kind, startNumberSetAt: null, lastNumber: null, nextNumber: null, suggestedStartNumber: '0000000001', version: 1 });

function fakeBackend() {
  const state = { sequences: [unset('invoice'), unset('protocol_117'), unset('sales_report')], patches: 0 };
  const json = (route, status, body) =>
    route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });

  async function supabase(route) {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (url.pathname === '/auth/v1/token') {
      if (url.searchParams.get('grant_type') === 'password') {
        const body = JSON.parse(req.postData() ?? '{}');
        if (body.email !== ACCOUNT.email || body.password !== ACCOUNT.password) {
          return json(route, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
        }
      }
      return json(route, 200, session());
    }
    if (url.pathname === '/auth/v1/user') return json(route, 200, user);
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
    if (url.pathname === '/api/v1/me') {
      return json(route, 200, {
        id: ACCOUNT.id, email: ACCOUNT.email, fullName: 'Елица Маринова',
        workspaces: [{ id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e04', name: 'Счетоводна кантора Стоянови', role: 'workspace_owner' }],
      });
    }
    if (url.pathname === `/api/v1/companies/${COMPANY_ID}/sequences` && req.method() === 'GET') {
      return json(route, 200, { items: state.sequences, nextCursor: null });
    }
    const m = url.pathname.match(new RegExp(`^/api/v1/companies/${COMPANY_ID}/sequences/(\\w+)$`));
    if (m && req.method() === 'PATCH') {
      state.patches += 1;
      const body = JSON.parse(req.postData() ?? '{}');
      const current = state.sequences.find((s) => s.kind === m[1]);
      if (!current) return json(route, 400, { error: { code: 'VALIDATION_FAILED', message: 'Има грешки във формата' } });
      const updated = {
        ...current,
        startNumberSetAt: '2026-12-01T08:05:00Z',
        nextNumber: String(body.startNumber).padStart(10, '0'),
        suggestedStartNumber: null,
        version: current.version + 1,
      };
      state.sequences = state.sequences.map((s) => (s.kind === current.kind ? updated : s));
      return json(route, 200, updated);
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
  assert.fail('Playwright is not installed');
}

// ADR-001 §16: "axe ... в Playwright; CI спира при нарушение serious или critical".
async function seriousOrCritical(page) {
  const mod = await import('@axe-core/playwright');
  const AxeBuilder = mod.default ?? mod.AxeBuilder;
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')})`);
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

// ADR-001 §16 "Фокусът се вижда": the focused element matches :focus-visible and it (or its field wrapper) looks
// different without the focus: outline, shadow, border, background.
async function focusIsVisible(page) {
  await sleep(250); // the transitions of the theme
  const focused = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const sig = (n) => {
      const cs = getComputedStyle(n);
      return [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.boxShadow, cs.borderTopColor, cs.backgroundColor].join('|');
    };
    return {
      sig: [el, el.parentElement, el.parentElement?.parentElement].filter(Boolean).map(sig).join(' / '),
      visible: el.matches(':focus-visible'),
      what: `<${el.tagName.toLowerCase()}> ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? ''}`,
    };
  });
  if (focused === null) return { ok: false, what: 'the focus is on <body>' };
  const handle = await page.evaluateHandle(() => document.activeElement);
  await handle.evaluate((el) => el.blur());
  await sleep(250);
  const unfocused = await handle.evaluate((el) => {
    const sig = (n) => {
      const cs = getComputedStyle(n);
      return [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.boxShadow, cs.borderTopColor, cs.backgroundColor].join('|');
    };
    return [el, el.parentElement, el.parentElement?.parentElement].filter(Boolean).map(sig).join(' / ');
  });
  await handle.evaluate((el) => el.focus());
  await sleep(100);
  return { ok: focused.visible && focused.sig !== unfocused, what: focused.what };
}

describe('INV-161 К11: the screen "Номерация" with the keyboard only, in a browser', () => {
  let browser;
  let preview;
  let base;
  let outDir;
  let out = '';

  before(async () => {
    outDir = mkdtempSync(join(tmpdir(), 'invoicely-inv161-web-'));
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
    browser = await (await loadPlaywright()).launch();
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

  async function openScreen() {
    const context = await browser.newContext({ locale: 'bg-BG', timezoneId: 'Europe/Sofia', viewport: { width: 1280, height: 900 } });
    const backend = fakeBackend();
    await context.route(`${SUPABASE_URL}/**`, backend.supabase);
    await context.route(`${API_URL}/**`, backend.api);
    const page = await context.newPage();
    await page.goto(`${base}${SCREEN}`);
    await page.getByLabel(T.email, { exact: true }).fill(ACCOUNT.email);
    await page.getByLabel(T.password, { exact: true }).fill(ACCOUNT.password);
    await page.getByRole('button', { name: T.login, exact: true }).click();
    try {
      await page.getByText(T.invoice, { exact: true }).first().waitFor({ state: 'visible', timeout: WAIT });
    } catch {
      assert.fail(`the screen did not open at ${SCREEN}; the page shows: ${(await page.evaluate(() => document.body.innerText)).slice(0, 500)}`);
    }
    // The focus starts from the top of the page.
    await page.evaluate(() => {
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    });
    return { context, page, backend };
  }

  const dialog = (page) => page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').first();
  const focusInDialog = (page) =>
    page.evaluate(() => document.activeElement?.closest('[role="dialog"], [role="alertdialog"]') !== null);

  // Tab until `isTarget(label)` is true in the browser; every stop on the way is checked for a visible focus. A Tab
  // past the last element of the page leaves the document (the focus is on <body>): that is not a stop of the screen,
  // so it is not checked (К11 and ADR-001 §16 ask a visible focus on the screen, not a focus trap on the page).
  async function tabTo(page, isTarget, arg, problems, max = 40) {
    for (let i = 0; i < max; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(() => document.activeElement === null || document.activeElement === document.body)) continue;
      const r = await focusIsVisible(page);
      if (!r.ok) problems.push(`Tab ${i + 1}: no visible focus on ${r.what}`);
      if (await page.evaluate(isTarget, arg)) return true;
    }
    return false;
  }

  // The field of the invoice sequence: an input inside the section named "Фактури и известия".
  const onInvoiceField = (label) => {
    const el = document.activeElement;
    if (el?.tagName !== 'INPUT') return false;
    const section = el.closest('section, [role="group"], [role="region"]');
    return Boolean(section?.textContent?.includes(label));
  };
  const onButton = (name) => document.activeElement?.tagName === 'BUTTON' && document.activeElement.textContent?.trim() === name;

  test('К11: the screen and the dialog with the keyboard only: the focus is visible, Esc closes and gives it back, axe finds nothing serious or critical', { timeout: 300_000 }, async () => {
    const { context, page, backend } = await openScreen();
    try {
      const problems = [];
      const axe = [];

      // The screen as it opens.
      axe.push(...(await seriousOrCritical(page)).map((v) => `the screen: ${v}`));

      // К2 with the keyboard: "0", Tab to "Задай", Enter: the error under the field.
      assert.ok(await tabTo(page, onInvoiceField, T.invoice, problems), `Tab did not reach the field of "${T.invoice}"`);
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.type('0');
      assert.ok(await tabTo(page, onButton, T.set, problems, 5), `Tab did not reach "${T.set}" after the field`);
      await page.keyboard.press('Enter');
      await page.getByText(T.invalid).first().waitFor({ state: 'visible', timeout: WAIT }); // К2
      axe.push(...(await seriousOrCritical(page)).map((v) => `the error under the field: ${v}`));

      // К3 with the keyboard: "150", "Задай", the dialog keeps the focus; Esc closes it and gives the focus back.
      assert.ok(await tabTo(page, onInvoiceField, T.invoice, problems), `Tab did not come back to the field of "${T.invoice}"`);
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.type('150');
      assert.ok(await tabTo(page, onButton, T.set, problems, 5), `Tab did not reach "${T.set}" after the field`);
      await page.keyboard.press('Enter');
      await dialog(page).waitFor({ state: 'visible', timeout: WAIT });
      assert.match(await dialog(page).innerText(), new RegExp(T.dialogFirst.replace(/[.]/g, '\\.'))); // К3
      assert.equal(await focusInDialog(page), true, 'the focus is not in the dialog when it opens'); // ADR-001 §16
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press('Tab');
        assert.equal(await focusInDialog(page), true, `after Tab ${i + 1} the focus is outside the dialog`); // ADR-001 §16
        const r = await focusIsVisible(page);
        if (!r.ok) problems.push(`dialog, Tab ${i + 1}: no visible focus on ${r.what}`);
      }
      axe.push(...(await seriousOrCritical(page)).map((v) => `the dialog: ${v}`));
      await page.keyboard.press('Escape');
      await dialog(page).waitFor({ state: 'hidden', timeout: WAIT }); // К3: Esc затваря
      assert.equal(await page.evaluate(onButton, T.set), true, 'the focus did not go back to "Задай" after Esc'); // ADR-001 §16
      assert.equal(backend.state.patches, 0); // К3: без заявка

      // К4 with the keyboard: Enter opens the dialog again, Tab to its "Задай", Enter sets the number.
      await page.keyboard.press('Enter');
      await dialog(page).waitFor({ state: 'visible', timeout: WAIT });
      let onAction = await page.evaluate((name) => {
        const el = document.activeElement;
        return el?.closest('[role="dialog"], [role="alertdialog"]') !== null && el?.textContent?.trim() === name;
      }, T.set);
      for (let i = 0; i < 6 && !onAction; i++) {
        await page.keyboard.press('Tab');
        onAction = await page.evaluate((name) => {
          const el = document.activeElement;
          return el?.closest('[role="dialog"], [role="alertdialog"]') !== null && el?.textContent?.trim() === name;
        }, T.set);
      }
      assert.ok(onAction, `Tab did not reach "${T.set}" in the dialog`);
      await page.keyboard.press('Enter');
      await page.getByText(/Следващ номер:\s*0000000150/).first().waitFor({ state: 'visible', timeout: WAIT }); // К4
      assert.equal(backend.state.patches, 1); // К4
      assert.notEqual(await page.evaluate(() => document.activeElement === document.body), true, 'the focus is lost after the number is set'); // ADR-001 §16
      axe.push(...(await seriousOrCritical(page)).map((v) => `the set sequence: ${v}`));

      assert.deepEqual(problems, []); // К11: фокусът се вижда
      assert.deepEqual(axe, []); // К11: axe няма нарушения „serious“ или „critical“
    } finally {
      await context.close();
    }
  });
});
