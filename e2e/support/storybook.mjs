// The built Storybook of apps/web in a real browser, for the node:test files that check the stories (INV-212
// e2e/storybook.test.mjs, INV-213 e2e/shell-components-browser.test.mjs, INV-215 e2e/filter-components-browser.test.mjs).
// Each file builds its own copy into a temp folder and serves it on a free port, so two files never race over one
// folder or one port.
// The functions passed to page.evaluate run in the browser, where `document` exists:
/* global document */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

const { fetch } = globalThis;
export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const webDir = join(root, 'apps/web');
export const WEB = ['--filter', '@invoicely/web'];
export const QUIET = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', CI: 'true' };

export async function freePort() {
  return new Promise((res, rej) => {
    const srv = createNetServer();
    srv.once('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => res(port));
    });
  });
}

export function stop(child) {
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    // already gone
  }
}

// Starts a long-running command and waits until `url` answers. Returns the process and what it printed.
export async function serve(args, cwd, url) {
  const log = { text: '' };
  const child = spawn('pnpm', args, { cwd, detached: true, env: QUIET, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => (log.text += d));
  child.stderr.on('data', (d) => (log.text += d));
  const deadline = Date.now() + 120_000;
  let up = false;
  while (Date.now() < deadline && child.exitCode === null && !up) {
    try {
      up = (await fetch(url)).ok;
    } catch {
      await sleep(300);
    }
  }
  if (!up) stop(child);
  assert.ok(up, `\`pnpm ${args.join(' ')}\` did not answer on ${url}; it printed:\n${log.text.slice(-3000)}`);
  return child;
}

// `pnpm --filter @invoicely/web build-storybook`, as CI runs it, into a new temp folder named `prefix…`. The caller
// checks `build.status` (a failed build is a failed test) and later removes `outDir` (serveStorybook's close does).
export function buildStorybook(prefix) {
  const outDir = mkdtempSync(join(tmpdir(), prefix));
  const build = spawnSync('pnpm', [...WEB, 'build-storybook', '--output-dir', outDir], {
    cwd: root, encoding: 'utf8', env: QUIET, timeout: 300_000,
  });
  return { outDir, build };
}

// Serves the built Storybook in `outDir` with `vite preview` and opens Chromium with one context for every page (axe
// opens its own page in it). `openStory(id, viewport?)` opens one story alone, as Storybook shows it in its canvas, and
// waits until it is drawn and its fonts have loaded.
export async function serveStorybook(outDir) {
  const index = JSON.parse(readFileSync(join(outDir, 'index.json'), 'utf8'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const preview = await serve(
    ['exec', 'vite', 'preview', '--outDir', outDir, '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    webDir,
    `${base}/iframe.html`,
  );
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
    rmSync(outDir, { recursive: true, force: true });
  }

  return { base, index, context, stories, storiesOf, openStory, close };
}
