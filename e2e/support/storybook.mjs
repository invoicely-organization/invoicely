// The built Storybook of apps/web in a real browser, for the node:test files that check the stories (INV-212
// e2e/storybook.test.mjs, INV-213 e2e/shell-components-browser.test.mjs, INV-214 e2e/data-components-browser.test.mjs,
// INV-215 e2e/filter-components-browser.test.mjs, INV-216 e2e/ai-components-browser.test.mjs). The files of one run of `node --test` share one build
// (buildStorybook); each file serves it on a free port of its own and opens its own Chromium, so two files never race
// over one port.
// The functions passed to page.evaluate run in the browser, where these globals exist:
/* global document, getComputedStyle, window */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { AxeBuilder } from '@axe-core/playwright';
import { chromium } from 'playwright';

const { fetch } = globalThis;
export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const webDir = join(root, 'apps/web');
export const WEB = ['--filter', '@invoicely/web'];
export const QUIET = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', CI: 'true' };

// A free port for a server that cannot take one of its own (`storybook dev` refuses `--port 0`): from below the
// ephemeral range, where the kernel's bind to port 0 and Docker's published ports of the other files of the run do not
// land in the seconds before the server listens. The same function as the ports of the E2E stack.
export { freePort } from '../../tools/e2e/stack.mjs';

export function stop(child) {
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    // already gone
  }
}

// Starts a long-running command and waits until `url` answers. `url` is the address, or a function that finds it in
// what the command has printed so far (null until it is there), for a server that takes a free port of its own.
// Returns the process and the address that answered.
export async function serve(args, cwd, url) {
  const log = { text: '' };
  const child = spawn('pnpm', args, { cwd, detached: true, env: QUIET, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => (log.text += d));
  child.stderr.on('data', (d) => (log.text += d));
  const deadline = Date.now() + 120_000;
  let address = null;
  let up = false;
  while (Date.now() < deadline && child.exitCode === null && !up) {
    address = typeof url === 'function' ? url(log.text) : url;
    try {
      up = address !== null && (await fetch(address)).ok;
    } catch {
      // not listening yet
    }
    if (!up) await sleep(300);
  }
  if (!up) stop(child);
  assert.ok(up, `\`pnpm ${args.join(' ')}\` did not answer on ${address ?? 'an address of its output'}; it printed:\n${log.text.slice(-3000)}`);
  return { child, url: address };
}

const BUILD_TIMEOUT = 300_000;

// `pnpm --filter @invoicely/web build-storybook`, as CI runs it, into `outDir`.
function buildInto(outDir) {
  const build = spawnSync('pnpm', [...WEB, 'build-storybook', '--output-dir', outDir], {
    cwd: root, encoding: 'utf8', env: QUIET, timeout: BUILD_TIMEOUT,
  });
  return { outDir, build };
}

// INV-214: one build of Storybook for the whole run of `node --test`. CI has 15 minutes for the job, and each test file
// that built its own copy took a build's time of the machine more. The runner starts every file in a process of its own
// (with NODE_TEST_CONTEXT set), so the files share a folder named after the runner: its pid and its start time, which
// `ps` gives (a pid can be used again, a pid with its start time cannot). The first file that asks builds into it, the
// others wait for its result and serve the same folder. No file knows when the others are done with it, so the shared
// folder stays after the run (about 8 MB) and the first file of a later run removes the folders of every runner that is
// gone. Outside the runner, or without `ps`, a file builds its own copy into a temp folder named `prefix…`, removed by
// its close, as before; `prefix` names only that folder.
const SHARED = 'invoicely-storybook-run-';
const sharedDirs = new Set();
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// The name of the run of the process `pid` (`<pid>-<hash of its start time>`), or null when `ps` does not know it.
function runOf(pid) {
  const started = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8' });
  const text = started.status === 0 ? started.stdout.trim() : '';
  return text === '' ? null : `${pid}-${createHash('sha256').update(text).digest('hex').slice(0, 12)}`;
}

// Removes the shared folders (and their results) of every run whose runner no longer runs.
function removeGoneRuns() {
  for (const name of readdirSync(tmpdir())) {
    const m = new RegExp(`^${SHARED}((\\d+)-[0-9a-f]{12})(\\.json(\\.tmp)?)?$`).exec(name);
    if (m && runOf(Number(m[2])) !== m[1]) rmSync(join(tmpdir(), name), { recursive: true, force: true });
  }
}

// Storybook built for this run, in `outDir`. The caller checks `build.status` (a failed build is a failed test) and
// later lets go of `outDir` with removeStorybookBuild (serveStorybook's close does), which keeps a shared folder.
export function buildStorybook(prefix) {
  const run = process.env.NODE_TEST_CONTEXT ? runOf(process.ppid) : null;
  if (run === null) return buildInto(mkdtempSync(join(tmpdir(), prefix)));
  removeGoneRuns();
  const outDir = join(tmpdir(), `${SHARED}${run}`);
  const resultFile = `${outDir}.json`;
  sharedDirs.add(outDir);
  try {
    mkdirSync(outDir);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    // Another file of this run builds it: wait for its result.
    const deadline = Date.now() + BUILD_TIMEOUT + 60_000;
    while (!existsSync(resultFile) && Date.now() < deadline) sleepSync(500);
    assert.ok(existsSync(resultFile), `the shared build of Storybook in ${outDir} gave no result in time`);
    return { outDir, build: JSON.parse(readFileSync(resultFile, 'utf8')) };
  }
  const { build } = buildInto(outDir);
  writeFileSync(`${resultFile}.tmp`, JSON.stringify({ status: build.status, stdout: build.stdout, stderr: build.stderr }));
  renameSync(`${resultFile}.tmp`, resultFile);
  return { outDir, build };
}

// Removes a folder of buildStorybook, unless it is the build shared by the other files of the run.
export function removeStorybookBuild(outDir) {
  if (!sharedDirs.has(outDir)) rmSync(outDir, { recursive: true, force: true });
}

// The address `vite preview` prints when it listens („Local: http://127.0.0.1:<port>/“).
const PREVIEW_ADDRESS = /http:\/\/127\.0\.0\.1:\d+/;

// Serves the built Storybook in `outDir` with `vite preview` and opens Chromium with one context for every page (axe
// opens its own page in it). `openStory(id, viewport?)` opens one story alone, as Storybook shows it in its canvas, and
// waits until it is drawn and its fonts have loaded.
// `vite preview` takes a free port itself (`--port 0`) and the address is read from what it prints. A port chosen here
// first and given to it was free only until then: it listens a second or two later, after pnpm and its config have
// loaded, and the files of the run that share the build start their servers at the same moment (CI 01.12.2026, run
// 46721562562: „Port 39509 is already in use“, every test of e2e/filter-components-browser.test.mjs cancelled).
export async function serveStorybook(outDir) {
  const index = JSON.parse(readFileSync(join(outDir, 'index.json'), 'utf8'));
  const { child: preview, url } = await serve(
    ['exec', 'vite', 'preview', '--outDir', outDir, '--host', '127.0.0.1', '--port', '0', '--strictPort'],
    webDir,
    (printed) => {
      const address = PREVIEW_ADDRESS.exec(printed)?.[0];
      return address === undefined ? null : `${address}/iframe.html`;
    },
  );
  const base = new URL(url).origin;
  const browser = await chromium.launch();
  const context = await browser.newContext();

  const stories = () => Object.values(index.entries).filter((e) => e.type === 'story');
  const storiesOf = (title) => stories().filter((e) => e.title === title);

  async function openStory(id, viewport) {
    const page = await context.newPage();
    if (viewport) await page.setViewportSize(viewport);
    await page.goto(`${base}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
    // Storybook marks the page with a class when the story is shown or has failed; the story itself comes a moment later.
    await page.waitForFunction(
      () =>
        document.body.classList.contains('sb-show-errordisplay') ||
        (document.body.classList.contains('sb-show-main') && document.querySelector('#storybook-root > *') !== null),
    );
    assert.ok(await page.evaluate(() => document.body.classList.contains('sb-show-main')), `the story ${id} shows an error`);
    await page.evaluate(() => document.fonts.ready);
    return page;
  }

  async function close() {
    await browser.close();
    stop(preview);
    removeStorybookBuild(outDir);
  }

  return { base, index, context, stories, storiesOf, openStory, close };
}

// --- what the browser tests of the shared parts check in a story (INV-213, INV-214) ---------------------------------

// The id Storybook gives the export `name` of the file with the title `title`: its `sanitize` of the title, and of the
// name of the story, which `storyNameFromExport` makes from the export by splitting it at the capitals.
const sanitize = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const storyId = (title, name) => `${sanitize(title)}--${sanitize(name.replace(/([a-z0-9])([A-Z])/g, '$1 $2'))}`;

// ADR-001 §16 "Фокусът се вижда": the focused element matches :focus-visible and looks different from itself without
// the focus (its outline, ring, edge, background or underline). The same check as focusIsVisible of e2e/support/a11y.ts
// for the scenarios of the screens, over the same properties: a file of `node --test` cannot import that .ts file.
export async function focusIsVisible(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return { ok: false, what: 'the focus is on <body>' };
    const look = (e) => {
      const s = getComputedStyle(e);
      return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor, s.textDecorationColor].join('|');
    };
    const what = `<${el.tagName.toLowerCase()}> ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? ''}`;
    const focused = look(el);
    const visible = el.matches(':focus-visible');
    el.blur();
    const unfocused = look(el);
    el.focus();
    return { ok: visible && focused !== unfocused, what };
  });
}

// ADR-001 §16, the story `where` open in `page` with the keyboard only: Tab goes to every element that takes a click,
// and the focus must show on each; then axe (with the contrast) over the story. One line for each problem.
export async function keyboardAndAxeProblems(page, where) {
  const problems = [];
  const stops = await page.locator('#storybook-root').evaluate(
    (el) => el.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])').length,
  );
  for (let i = 0; i < stops; i += 1) {
    await page.keyboard.press('Tab');
    const focus = await focusIsVisible(page);
    if (!focus.ok) problems.push(`${where}: no visible focus on ${focus.what}`);
  }
  const { violations } = await new AxeBuilder({ page }).include('#storybook-root').analyze();
  for (const v of violations) {
    if (v.impact === 'serious' || v.impact === 'critical') {
      problems.push(`${where}: ${v.impact} ${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`);
    }
  }
  return problems;
}

export const box = (locator) => locator.evaluate((el) => {
  const r = el.getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
});
export const pageScrollsSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
export const hash = (page) => page.evaluate(() => window.location.hash);
// The computed value of the CSS property `prop` of the element of `locator`.
export const style = (locator, prop) => locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
export const near = (a, b, d = 1) => Math.abs(a - b) <= d;

// The [r, g, b] of a colour as the browser gives it ("rgb(r, g, b)" or "rgba(…)"); [] for anything else.
export const rgbOf = (css) => (/rgba?\(([^)]+)\)/.exec(css)?.[1] ?? '').split(',').slice(0, 3).map((v) => Number.parseFloat(v));
// Whether the colour `css` is the [r, g, b] of the prototype: the tokens are HSL, which round a channel to ±1 of its hex.
export const sameColour = (css, rgb) => {
  const got = rgbOf(css);
  return got.length === 3 && got.every((v, i) => Math.abs(v - rgb[i]) <= 1);
};

// WCAG 2.1, "contrast ratio" and "relative luminance", of two colours as the browser gives them ("rgb(r, g, b)"): the
// contrast a test measures itself besides axe (INV-214 the hot tile, INV-216 the text on the AI boxes).
export function contrast(a, b) {
  const lum = (rgb) => {
    const [r, g, bl] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
