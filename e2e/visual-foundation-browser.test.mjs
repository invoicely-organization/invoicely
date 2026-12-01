// INV-100: the visual foundation in a real browser (Playwright, ADR-001 §18): К1, К2, К3, К8, К9, and the steps of
// "Как проверявам на staging" (1: К1, 2: К2, 3: К3, 4: К9) against the built web, with Supabase Auth and the api
// answered by the test, as in e2e/login.test.mjs (INV-68).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - the top bar is a <header> (role "banner"); the avatar is a Radix dropdown-menu trigger (aria-haspopup="menu") in it;
//   the menu (role "menu") shows the email and a menu item "Изход";
// - the theme defines `--primary` on the document (shadcn's cssVariables, Agent notes), and `bg-primary` reads it;
// - axe runs from `@axe-core/playwright` or `axe-core`, a root devDependency (ADR-001 §16: "axe в Playwright").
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

// Addresses the browser never really reaches: the test answers them.
const SUPABASE_URL = 'https://invoicelyprobe100.supabase.co';
const SUPABASE_KEY = 'sb_publishable_invoicely_probe100_not_a_real_key';
const API_URL = 'https://invoicely-api-probe100.example.bg';

// A made-up accountant of a made-up office.
const ACCOUNT = { id: '0193b7d2-4c1e-7a2b-9d3f-5e6a7b8c9d0e', email: 'elitsa.marinova@schetovodstvo-rila.bg', password: 'Byala-Reka-2026!' };

// Texts from the criteria.
const T = {
  email: 'Имейл', // INV-68 К1 (К10: texts unchanged)
  password: 'Парола', // INV-68 К1
  login: 'Вход', // К1, К10
  logout: 'Изход', // К2, К10
  noCompanies: 'Още нямаш фирми', // К3, К10
  brand: 'Invoicely', // К2: "„Invoicely“ вляво"
  companies: 'Табло', // К3: "„Фирми“ показва заглавие"; the screen is „Табло“ since INV-88 К18
};

const WAIT = 15_000;

// ---------------------------------------------------------------------------------------------------------------
// Supabase Auth and the api, as in e2e/login.test.mjs.

const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const KID = 'invoicely-probe100-key-1';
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
  last_sign_in_at: '2026-12-01T08:00:00Z', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {},
  identities: [], created_at: '2026-11-20T09:00:00Z', updated_at: '2026-12-01T08:00:00Z', is_anonymous: false,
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

function fakeBackend() {
  const issued = new Set();
  const json = (route, status, body) =>
    route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });

  async function supabase(route) {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      let body = {};
      try {
        body = JSON.parse(req.postData() ?? '{}');
      } catch {
        // falls through to invalid
      }
      if (body.email !== ACCOUNT.email || body.password !== ACCOUNT.password) {
        return json(route, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      }
      const s = session();
      issued.add(s.access_token);
      return json(route, 200, s);
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      const s = session();
      issued.add(s.access_token);
      return json(route, 200, s);
    }
    if (url.pathname === '/auth/v1/user') {
      const token = (req.headers()['authorization'] ?? '').replace(/^Bearer /i, '');
      return issued.has(token) ? json(route, 200, user) : json(route, 401, { code: 'bad_jwt', message: 'invalid JWT' });
    }
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: CORS });
    return json(route, 404, { code: 'not_found', message: 'not found' });
  }

  async function api(route) {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const token = (req.headers()['authorization'] ?? '').replace(/^Bearer /i, '');
    if (url.pathname === '/api/v1/me') {
      return issued.has(token)
        ? json(route, 200, { id: ACCOUNT.id, email: ACCOUNT.email })
        : json(route, 401, { error: { code: 'UNAUTHENTICATED', message: 'Нужен е вход' } });
    }
    return json(route, 404, { error: { code: 'NOT_FOUND', message: 'Няма такъв адрес' } });
  }

  return { supabase, api };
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
async function axeViolations(page) {
  try {
    const mod = await import('@axe-core/playwright');
    const AxeBuilder = mod.default ?? mod.AxeBuilder;
    const res = await new AxeBuilder({ page }).analyze();
    return res.violations;
  } catch (e) {
    if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e;
  }
  let source;
  try {
    const mod = await import('axe-core');
    source = mod.default?.source ?? mod.source;
  } catch (e) {
    if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e;
  }
  assert.ok(source, 'axe is not installed: add `@axe-core/playwright` or `axe-core` as a root devDependency (К9; ADR-001 §16)');
  await page.addScriptTag({ content: source });
  return page.evaluate(async () => (await globalThis.axe.run(document)).violations);
}

const seriousOrCritical = (violations) =>
  violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')})`);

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

function rgbOf(css) {
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(css);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function hueOf([r, g, b]) {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  if (max === min) return null;
  const d = max - min;
  let h;
  if (max === R) h = ((G - B) / d) % 6;
  else if (max === G) h = (B - R) / d + 2;
  else h = (R - G) / d + 4;
  return (h * 60 + 360) % 360;
}

describe('INV-100 in a browser: theme, shared/ui, the top bar, PageState, keyboard and axe', () => {
  let browser;
  let preview;
  let base;
  let outDir;
  let out = '';

  before(async () => {
    outDir = mkdtempSync(join(tmpdir(), 'invoicely-inv100-web-'));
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

  async function open(path = '/') {
    const context = await browser.newContext({ locale: 'bg-BG', timezoneId: 'Europe/Sofia', viewport: { width: 1280, height: 800 } });
    const backend = fakeBackend();
    await context.route(`${SUPABASE_URL}/**`, backend.supabase);
    await context.route(`${API_URL}/**`, backend.api);
    const page = await context.newPage();
    await page.goto(`${base}${path}`);
    return { context, page };
  }

  const loc = (page) => ({
    email: page.getByLabel(T.email, { exact: true }),
    password: page.getByLabel(T.password, { exact: true }),
    login: page.getByRole('button', { name: T.login, exact: true }),
    noCompanies: page.getByText(T.noCompanies),
    banner: page.getByRole('banner'),
    avatar: page.getByRole('banner').locator('[aria-haspopup="menu"]'),
  });

  async function seen(locator, what) {
    try {
      await locator.first().waitFor({ state: 'visible', timeout: WAIT });
    } catch {
      assert.fail(`not visible: ${what}`);
    }
  }

  async function logIn(page) {
    const l = loc(page);
    await seen(l.email, `field "${T.email}"`);
    await l.email.fill(ACCOUNT.email);
    await l.password.fill(ACCOUNT.password);
    await l.login.click();
    await seen(l.noCompanies, `"${T.noCompanies}" after login`);
  }

  // The look of a control: the font, and whether it is Chromium's default (outset/inset border, grey ButtonFace).
  const looks = (locator) =>
    locator.evaluateAll((els) =>
      els
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => {
          const cs = getComputedStyle(el);
          return {
            tag: el.tagName.toLowerCase(),
            name: el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.getAttribute('name') ?? '',
            font: cs.fontFamily,
            border: cs.borderTopStyle,
            background: cs.backgroundColor,
          };
        }),
    );

  function assertNoBrowserDefault(controls, why) {
    assert.ok(controls.length > 0, `no controls found (${why})`);
    for (const c of controls) {
      // К1: "шрифтът" is the one of the theme. Since the look follows the prototype (decided on 01.12.2026) the text is
      // in Onest; Manrope stays for the headings.
      assert.match(c.font, /onest/i, `<${c.tag}> "${c.name}" is not in Onest: ${c.font} (${why})`);
      // К1: "Бутон или поле с вида по подразбиране на браузъра няма": Chromium's defaults are outset/inset borders and the
      // grey ButtonFace background rgb(239, 239, 239).
      assert.ok(!['outset', 'inset'].includes(c.border), `<${c.tag}> "${c.name}" has the browser's default ${c.border} border (${why})`);
      assert.notEqual(c.background, 'rgb(239, 239, 239)', `<${c.tag}> "${c.name}" has the browser's default grey background (${why})`);
    }
  }

  // К1 / staging step 1 --------------------------------------------------------------------------------------------
  test('К1: the login is in Onest with a Manrope heading, its fields and button are not browser defaults, and "Вход" is bg-primary in orange', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      const l = loc(page);
      await seen(l.login, `button "${T.login}"`);
      // К1: the fonts of the theme, as in the prototype: Onest for the text of the page and Manrope for the heading, and
      // both font faces really loaded (not a fallback).
      const font = await page.evaluate(async () => {
        await document.fonts.ready;
        const loaded = (name) => [...document.fonts].some((f) => name.test(f.family) && f.status === 'loaded');
        return {
          body: getComputedStyle(document.body).fontFamily,
          heading: getComputedStyle(document.querySelector('h1')).fontFamily,
          onest: loaded(/onest/i),
          manrope: loaded(/manrope/i),
        };
      });
      assert.match(font.body, /onest/i, `the page font is ${font.body}, not Onest (К1)`);
      assert.match(font.heading, /manrope/i, `the heading font is ${font.heading}, not Manrope (К1)`);
      assert.ok(font.onest, 'no Onest font face is loaded on the login, so the browser shows a fallback font (К1)');
      assert.ok(font.manrope, 'no Manrope font face is loaded on the login, so the heading shows a fallback font (К1)');
      assertNoBrowserDefault(await looks(page.locator('button, input, select, textarea')), 'К1: the login');
      // К1: "бутонът „Вход“ е в основния цвят (bg-primary)"
      const cls = await l.login.getAttribute('class');
      assert.ok((cls ?? '').split(/\s+/).includes('bg-primary'), `"Вход" has no bg-primary class: ${cls} (К1)`);
      // Staging step 1: "оранжев бутон „Вход“". Agent notes: --primary is orange (24 95% 53%); the test allows any orange.
      // Decided on 01.12.2026 (Yoan: "реши го сам"): white on 24 95% 53% is about 2.8:1, below the 4.5:1 of ADR-001 §16
      // (approved ADR) and К9's axe check, so the ADR wins over the starter's value: keep an orange hue (10°–45°) but pick
      // a pair with at least 4.5:1, e.g. orange-700 with white, or orange-500 with dark text.
      const bg = rgbOf(await l.login.evaluate((el) => getComputedStyle(el).backgroundColor));
      assert.ok(bg, '"Вход" has no solid background colour (К1)');
      const hue = hueOf(bg);
      assert.ok(hue !== null && hue >= 10 && hue <= 45, `"Вход" is rgb(${bg.join(', ')}), not orange (staging step 1)`);
    } finally {
      await context.close();
    }
  });

  // К2 / staging step 2 --------------------------------------------------------------------------------------------
  test('К2: after login the top bar has "Invoicely" on the left, the avatar on the right and between them the switcher of the firm (INV-90)', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page);
      const l = loc(page);
      await seen(l.banner, 'the top bar (a <header>, role banner) (К2)');
      const brand = l.banner.getByText(T.brand, { exact: true });
      await seen(brand, `"${T.brand}" in the top bar (К2)`);
      await seen(l.avatar, 'the avatar menu trigger in the top bar (К2)');
      const bar = await l.banner.first().boundingBox();
      const b = await brand.first().boundingBox();
      const a = await l.avatar.first().boundingBox();
      assert.ok(bar && b && a, 'no box for the top bar, "Invoicely" or the avatar');
      // К2: "„Invoicely“ вляво, а вдясно аватар"
      assert.ok(b.x + b.width / 2 < bar.x + bar.width / 3, `"Invoicely" is not on the left of the top bar (К2)`);
      assert.ok(a.x + a.width / 2 > bar.x + (2 * bar.width) / 3, 'the avatar is not on the right of the top bar (К2)');
      // К2: "Между тях има празно място за превключвателя на фирми"; INV-90 К14 puts the switcher there, right after
      // "Invoicely" (a button that opens a panel, aria-haspopup="dialog"). „Кантора: {име}“ (INV-80 К4) stands before the
      // avatar for a user with a workspace; nothing else is between them.
      const between = await l.banner.locator('button, a[href], input, select, textarea, [role="combobox"]').evaluateAll(
        (els, [left, right]) =>
          els
            .filter((el) => el.getClientRects().length > 0)
            .filter((el) => el.getBoundingClientRect().left >= left && el.getBoundingClientRect().right <= right)
            .map((el) => {
              if (el.getAttribute('aria-haspopup') === 'dialog') return 'switcher';
              if (el.getAttribute('href') === '/workspace') return 'workspace';
              return el.outerHTML.slice(0, 80);
            }),
        [b.x + b.width, a.x],
      );
      assert.equal(between[0], 'switcher', 'the switcher of the firm is not right after "Invoicely" (INV-90 К14)');
      assert.deepEqual(between.filter((x) => x !== 'switcher' && x !== 'workspace'), [], 'other controls between "Invoicely" and the avatar (К2)');
    } finally {
      await context.close();
    }
  });

  test('К2: the avatar opens a menu with my email and "Изход", and "Изход" logs out', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page);
      const l = loc(page);
      await seen(l.avatar, 'the avatar menu trigger in the top bar (К2)');
      await l.avatar.first().click();
      const menu = page.getByRole('menu');
      await seen(menu, 'the menu of the avatar (К2)');
      await seen(menu.getByText(ACCOUNT.email, { exact: true }), `my email ${ACCOUNT.email} in the menu (К2)`);
      const logout = menu.getByRole('menuitem', { name: T.logout, exact: true });
      await seen(logout, `"${T.logout}" in the menu (К2)`);
      await logout.click();
      await seen(l.login, `the login after "${T.logout}" (К2; INV-68 К7)`);
    } finally {
      await context.close();
    }
  });

  test('К2: the top bar is there after a reload too (every screen after login)', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page);
      await page.reload();
      const l = loc(page);
      await seen(l.noCompanies, `"${T.noCompanies}" after a reload`);
      await seen(l.banner.getByText(T.brand, { exact: true }), `"${T.brand}" in the top bar after a reload (К2)`);
      await seen(l.avatar, 'the avatar after a reload (К2)');
    } finally {
      await context.close();
    }
  });

  // К3 / staging step 3 --------------------------------------------------------------------------------------------
  test('К3: with no companies "Табло" (was "Фирми", INV-88 К18) shows a heading and "Още нямаш фирми" in a card, not bare text', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page);
      // К3: "„Фирми“ показва заглавие"
      await seen(page.getByRole('heading', { name: T.companies, exact: true }), `the heading "${T.companies}" (К3)`);
      // К3: "PageState с „Още нямаш фирми“ в карта, а не голия текст". A card of the prototype has no border: it is a
      // rounded box whose surface differs from the page under it (white on the grey canvas).
      const card = await page.getByText(T.noCompanies).first().evaluate((el) => {
        const clear = 'rgba(0, 0, 0, 0)';
        const under = (from) => {
          for (let n = from; n; n = n.parentElement) {
            const bg = getComputedStyle(n).backgroundColor;
            if (bg !== clear) return bg;
          }
          return clear;
        };
        for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
          const cs = getComputedStyle(n);
          if (cs.backgroundColor !== clear && parseFloat(cs.borderTopLeftRadius) > 0 && cs.backgroundColor !== under(n.parentElement)) {
            return { tag: n.tagName.toLowerCase(), radius: cs.borderTopLeftRadius };
          }
        }
        return null;
      });
      assert.ok(card, `"${T.noCompanies}" is not inside a card (a rounded box on its own surface) (К3)`);
      assertNoBrowserDefault(await looks(page.locator('button, input, select, textarea')), 'К3: "Табло"');
    } finally {
      await context.close();
    }
  });

  // К8 -------------------------------------------------------------------------------------------------------------
  const PALETTE = /^(?:bg|text|border|ring|ring-offset|outline|shadow|fill|stroke|from|via|to|decoration|accent|caret|divide)-(?:\[|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d|black\b|white\b)/;

  test('К8: the primary button uses only token classes (bg-primary, text-primary-foreground, ring-ring)', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      const l = loc(page);
      await seen(l.login, `button "${T.login}"`);
      const classes = ((await l.login.getAttribute('class')) ?? '').split(/\s+/).filter(Boolean);
      const bare = classes.map((c) => c.split(':').pop().replace(/^!/, ''));
      assert.ok(bare.includes('bg-primary'), `no bg-primary on "Вход": ${classes.join(' ')} (К8)`);
      assert.ok(bare.includes('text-primary-foreground'), `no text-primary-foreground on "Вход": ${classes.join(' ')} (К8)`);
      assert.ok(bare.some((c) => /^ring-ring(\/\d+)?$/.test(c)), `no ring-ring on "Вход": ${classes.join(' ')} (К8)`);
      const literal = classes.filter((c) => PALETTE.test(c.split(':').pop().replace(/^!/, '')));
      assert.deepEqual(literal, [], 'the primary button has colour classes that are not tokens (К8)');
    } finally {
      await context.close();
    }
  });

  test('К8: changing --primary changes the primary button and its focus ring', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      const l = loc(page);
      await seen(l.login, `button "${T.login}"`);
      const raw = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary').trim());
      assert.ok(raw, 'the theme has no --primary on the document (К8: "Когато сменя --primary в темата")');
      // shadcn keeps "H S% L%" (Agent notes: "--primary: 24 95% 53%"); a full colour is accepted too. Green, far from orange.
      const green = /^[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%$/.test(raw) ? '120 100% 25%' : 'rgb(0, 128, 0)';
      // Keyboard focus on "Вход", so the focus ring shows (focus-visible).
      await l.password.focus();
      await page.keyboard.press('Tab');
      assert.equal(await l.login.evaluate((el) => el === document.activeElement), true, 'Tab from "Парола" does not reach "Вход"');
      const look = () =>
        l.login.evaluate((el) => {
          const cs = getComputedStyle(el);
          return { bg: cs.backgroundColor, ring: `${cs.boxShadow} | ${cs.outlineStyle} ${cs.outlineColor}` };
        });
      const before = await look();
      await page.evaluate((v) => document.documentElement.style.setProperty('--primary', v), green);
      const after = await look();
      assert.notEqual(after.bg, before.bg, 'changing --primary does not change the primary button (К8)');
      const rgb = rgbOf(after.bg);
      if (rgb) {
        assert.ok(Math.abs(rgb[0] - 0) <= 3 && Math.abs(rgb[1] - 128) <= 3 && Math.abs(rgb[2] - 0) <= 3, `the button is ${after.bg}, not the new --primary (К8)`);
      }
      assert.notEqual(after.ring, before.ring, `changing --primary does not change the focus ring: ${after.ring} (К8)`);
    } finally {
      await context.close();
    }
  });

  // К9 / staging step 4 --------------------------------------------------------------------------------------------
  // Remember how every focusable element looks without focus, then Tab through the page and compare. A field whose
  // frame is its wrapper (the search field of shared/ui, INV-215: the pill with the magnifier turns its outline dark
  // with `focus-within`) shows the focus on that wrapper, so the look of the parent is remembered too.
  async function snapshotFocusables(page) {
    await page.evaluate(() => {
      const map = new WeakMap();
      const look = (node) => {
        const cs = getComputedStyle(node);
        return { shadow: cs.boxShadow, outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`, border: cs.borderTopColor };
      };
      for (const el of document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')) {
        map.set(el, { ...look(el), parent: el.parentElement ? look(el.parentElement) : null });
      }
      globalThis.__inv100Unfocused = map;
    });
  }

  const focused = (page) =>
    page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const was = globalThis.__inv100Unfocused?.get(el);
      const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
      const shadow = cs.boxShadow !== 'none' && (!was || cs.boxShadow !== was.shadow);
      const border = Boolean(was) && cs.borderTopColor !== was.border;
      // The frame of the field is its wrapper: its shadow or outline changes with the focus inside it.
      const p = el.parentElement ? getComputedStyle(el.parentElement) : null;
      const frame =
        el.tagName.toLowerCase() === 'input' && Boolean(p) && Boolean(was?.parent) &&
        (p.boxShadow !== was.parent.shadow || `${p.outlineStyle} ${p.outlineWidth} ${p.outlineColor}` !== was.parent.outline);
      return {
        tag: el.tagName.toLowerCase(),
        control: ['button', 'input', 'select', 'textarea'].includes(el.tagName.toLowerCase()) || el.getAttribute('role') === 'button',
        name: el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.getAttribute('name') ?? '',
        label: el.labels?.[0]?.textContent?.trim() ?? '',
        menu: el.getAttribute('aria-haspopup') === 'menu',
        visible: outline || shadow || border || frame,
      };
    });

  async function tabThrough(page, max, why) {
    const seenControls = [];
    for (let i = 0; i < max; i += 1) {
      await page.keyboard.press('Tab');
      const f = await focused(page);
      if (!f) continue;
      if (f.control) {
        assert.ok(f.visible, `no visible focus on <${f.tag}> "${f.name || f.label}" (К9: "фокусът се вижда на всеки бутон и поле"; ${why})`);
        seenControls.push(f);
      }
    }
    return seenControls;
  }

  test('К9: with the keyboard only, focus is visible on every field and button of the login', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await seen(loc(page).login, `button "${T.login}"`);
      await snapshotFocusables(page);
      const controls = await tabThrough(page, 6, 'the login');
      assert.ok(controls.some((c) => c.label === T.email), `Tab never reached the field "${T.email}" (К9)`);
      assert.ok(controls.some((c) => c.label === T.password), `Tab never reached the field "${T.password}" (К9)`);
      assert.ok(controls.some((c) => c.name === T.login), `Tab never reached the button "${T.login}" (К9)`);
    } finally {
      await context.close();
    }
  });

  test('К9: login with Tab and Enter only, then on "Табло" the avatar gets visible focus and opens with Enter', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      const l = loc(page);
      await seen(l.email, `field "${T.email}"`);
      // Staging step 4: "Минавам входа само с Tab и Enter".
      for (let i = 0; i < 6 && !(await l.email.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press('Tab');
      assert.equal(await l.email.evaluate((el) => el === document.activeElement), true, `Tab never reached "${T.email}"`);
      await page.keyboard.type(ACCOUNT.email);
      await page.keyboard.press('Tab');
      await page.keyboard.type(ACCOUNT.password);
      await page.keyboard.press('Enter');
      await seen(l.noCompanies, `"${T.noCompanies}" after a keyboard-only login`);
      await snapshotFocusables(page);
      const controls = await tabThrough(page, 8, '"Табло"');
      assert.ok(controls.some((c) => c.menu), 'Tab never reached the avatar menu in the top bar (К9, К2)');
      // Back to the avatar and open it with Enter.
      for (let i = 0; i < 10 && !(await focused(page))?.menu; i += 1) await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Enter');
      await seen(page.getByRole('menuitem', { name: T.logout, exact: true }), `"${T.logout}" in the menu opened with Enter (К9)`);
      await page.keyboard.press('Escape');
    } finally {
      await context.close();
    }
  });

  test('К9: axe finds no serious or critical violation on the login', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await seen(loc(page).login, `button "${T.login}"`);
      assert.deepEqual(seriousOrCritical(await axeViolations(page)), []); // К9; ADR-001 §16
    } finally {
      await context.close();
    }
  });

  test('К9: axe finds no serious or critical violation on "Табло", with the avatar menu closed and open', { timeout: 60_000 }, async () => {
    const { context, page } = await open('/');
    try {
      await logIn(page);
      const l = loc(page);
      await seen(l.avatar, 'the avatar menu trigger in the top bar (К2)');
      assert.deepEqual(seriousOrCritical(await axeViolations(page)), []); // К9; ADR-001 §16
      await l.avatar.first().click();
      await seen(page.getByRole('menu'), 'the menu of the avatar (К2)');
      assert.deepEqual(seriousOrCritical(await axeViolations(page)), []); // К9: the open menu too
    } finally {
      await context.close();
    }
  });
});
