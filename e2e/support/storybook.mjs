// The built Storybook of apps/web in a real browser, for the tests of the shared components (e2e/storybook.test.mjs of
// INV-212, e2e/filter-components-browser.test.mjs of INV-215): `pnpm --filter @invoicely/web build-storybook` into a
// temp folder of its own (so no other run is in the way), served by `vite preview` on a free port, opened in Chromium.
// The functions passed to page.evaluate run in the browser, where these globals exist:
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
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const webDir = join(root, 'apps/web');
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

// Starts a long-running pnpm command and waits until `url` answers. Returns the process.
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

// Builds Storybook with the command CI runs (a failed build fails the caller's `before`), serves it and starts
// Chromium. `stop()` closes all three and removes the folder.
export async function startStorybook(prefix) {
  const outDir = mkdtempSync(join(tmpdir(), `invoicely-${prefix}-storybook-`));
  const build = spawnSync('pnpm', ['--filter', '@invoicely/web', 'build-storybook', '--output-dir', outDir], {
    cwd: root, encoding: 'utf8', env: QUIET, timeout: 300_000,
  });
  assert.equal(build.status, 0, `build-storybook failed:\n${`${build.stdout}\n${build.stderr}`.slice(-4000)}`);
  const index = JSON.parse(readFileSync(join(outDir, 'index.json'), 'utf8'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const preview = await serve(
    ['exec', 'vite', 'preview', '--outDir', outDir, '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    webDir,
    `${base}/iframe.html`,
  );
  const browser = await chromium.launch();
  return {
    build,
    outDir,
    index,
    base,
    browser,
    // The entries of index.json that are stories of `title`.
    storiesOf: (title) => Object.values(index.entries).filter((e) => e.type === 'story' && e.title === title),
    async stop() {
      await browser.close();
      stop(preview);
      rmSync(outDir, { recursive: true, force: true });
    },
  };
}

// The entry of the story `name` (as Storybook shows it) of `title`.
export function findStory(storybook, title, name) {
  const story = storybook.storiesOf(title).find((e) => e.name === name);
  assert.ok(story, `Storybook has no story "${name}" with the title "${title}"`);
  return story;
}

// Opens one story alone (the page Storybook shows in its canvas), in a browser context of its own (of `viewport`, when
// given), and waits until the story and the fonts are drawn. The caller closes it with `page.context().close()`.
export async function openStory(storybook, story, viewport) {
  const context = await storybook.browser.newContext(viewport ? { viewport } : {});
  const page = await context.newPage();
  await page.goto(`${storybook.base}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story`);
  // Storybook marks the page with a class when the story is shown or has failed; the story itself comes a moment later.
  await page.waitForFunction(
    () =>
      document.body.classList.contains('sb-show-errordisplay') ||
      (document.body.classList.contains('sb-show-main') && document.querySelector('#storybook-root > *') !== null),
  );
  assert.ok(await page.evaluate(() => document.body.classList.contains('sb-show-main')), `the story ${story.id} shows an error`);
  await page.evaluate(() => document.fonts.ready);
  return page;
}
