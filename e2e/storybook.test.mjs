// INV-212: Storybook for the shared components and the missing tokens of the theme, checked on the real commands and
// in a real browser (Playwright, ADR-001 §16: "axe в Playwright"). К1, К2, К3, К4 (with the contrast, which jsdom
// cannot measure), К6, К7, К8. The one test over every story file (К4, К5) is apps/web/src/stories.test.tsx.
//
// К3 "Същата команда върви в CI и червен build на Storybook прави CI червен": CI runs `pnpm test`, which runs this
// file; `before` below runs `pnpm --filter @invoicely/web build-storybook` and a failed build fails every test here.
//
// Contract this test assumes:
// - a story has the title "shared/ui/<Name>", so the sidebar has the group "shared/ui";
// - the classes bg-firm-1 … bg-firm-8 and bg-hot are shown by the stories with the title "shared/ui/Theme" (no
//   component uses them yet, and Tailwind makes a class only for a name it finds in a file);
// - the variants of Button and Badge are the keys of `variant` (and `size`) in the cva of button.tsx and badge.tsx.
// The functions passed to page.evaluate run in the browser, where these globals exist:
/* global document, getComputedStyle */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { AxeBuilder } from '@axe-core/playwright';
import { chromium } from 'playwright';

const { fetch } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const webDir = join(root, 'apps/web');
const webSrc = join(webDir, 'src');
const rel = (abs) => relative(root, abs).split(sep).join('/');
const WEB = ['--filter', '@invoicely/web'];
const QUIET = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', CI: 'true' };

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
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

// Starts a long-running command and waits until `url` answers. Returns the process and what it printed.
async function serve(args, cwd, url) {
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

function stop(child) {
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    // already gone
  }
}

// --- colours -----------------------------------------------------------------------------------------------------

const rgbOfHex = (hex) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const cssRgb = (hex) => `rgb(${rgbOfHex(hex).join(', ')})`;

// WCAG 2.1, "contrast ratio" and "relative luminance".
function luminance(hex) {
  const [r, g, b] = rgbOfHex(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrastWithWhite = (hex) => 1.05 / (luminance(hex) + 0.05);

// A token of the theme ("H S% L%" in :root of theme.css) as the rgb(...) a browser reports for it.
function themeRgb(token) {
  const css = readFileSync(join(webSrc, 'shared/ui/theme.css'), 'utf8');
  const m = new RegExp(`--${token}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`).exec(css);
  assert.ok(m, `theme.css has no --${token} in the form "H S% L%"`);
  const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const base = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h / 60) % 6];
  return `rgb(${base.map((v) => Math.round((v + l - c / 2) * 255)).join(', ')})`;
}

// К6: the eight colours of the firms, light theme: invoicely-knowledge, prototype/invoicly-ui/src/tokens/tokens.css,
// lines 59–66 (--color-firm-1 … --color-firm-8).
const FIRM = ['#ab413e', '#9a5600', '#687100', '#00804c', '#007e8f', '#116bb5', '#7055b0', '#9b4382'];
// К6: "преливка от #c4511a към #b04617".
const HOT = ['#c4511a', '#b04617'];

// The classes of every choice of a cva group (`variant: { default: '…', … }`) in a component of shared/ui.
function cvaChoices(file, group) {
  const src = readFileSync(join(webSrc, 'shared/ui', file), 'utf8');
  const block = new RegExp(`\\b${group}: \\{([^}]*)\\}`).exec(src);
  assert.ok(block, `${file} has no cva group "${group}"`);
  const choices = [...block[1].matchAll(/(\w+): '([^']*)'/g)].map((m) => ({ name: m[1], classes: m[2].split(/\s+/) }));
  assert.ok(choices.length > 0, `${file}: the group "${group}" is empty`);
  return choices;
}

// -----------------------------------------------------------------------------------------------------------------

describe('INV-212: Storybook of apps/web, built and opened in a browser', () => {
  let outDir;
  let build;
  let preview;
  let browser;
  let context;
  let base;
  let index;

  const storiesOf = (title) => Object.values(index.entries).filter((e) => e.type === 'story' && e.title === title);

  // Opens one story alone (the page Storybook shows in its canvas) and waits until it is drawn.
  async function openStory(id) {
    const page = await context.newPage();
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

  // The class lists of every element `selector` in every story of `title`.
  async function classListsOf(title, selector) {
    const lists = [];
    for (const story of storiesOf(title)) {
      const page = await openStory(story.id);
      lists.push(...(await page.locator(`#storybook-root ${selector}`).evaluateAll((els) => els.map((el) => [...el.classList]))));
      await page.close();
    }
    return lists;
  }

  before(async () => {
    outDir = mkdtempSync(join(tmpdir(), 'invoicely-inv212-storybook-'));
    // К3: the command of the task, as CI runs it; only the output folder is ours, so no other run is in the way.
    build = spawnSync('pnpm', [...WEB, 'build-storybook', '--output-dir', outDir], {
      cwd: root, encoding: 'utf8', env: QUIET, timeout: 300_000,
    });
    assert.equal(build.status, 0, `build-storybook failed (К3):\n${`${build.stdout}\n${build.stderr}`.slice(-4000)}`);
    index = JSON.parse(readFileSync(join(outDir, 'index.json'), 'utf8'));
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    preview = await serve(
      ['exec', 'vite', 'preview', '--outDir', outDir, '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
      webDir,
      `${base}/iframe.html`,
    );
    browser = await chromium.launch();
    // One context for every page: axe opens its own page in it.
    context = await browser.newContext();
  }, { timeout: 500_000 });

  after(async () => {
    await browser?.close();
    if (preview) stop(preview);
    if (outDir) rmSync(outDir, { recursive: true, force: true });
  });

  test('К1: `pnpm --filter @invoicely/web storybook` starts Storybook with the group "shared/ui" holding Button and Badge', async () => {
    const port = await freePort();
    // The last --port wins over the one in the script; --ci opens no browser and asks nothing.
    const dev = await serve([...WEB, 'storybook', '--ci', '--port', String(port)], root, `http://127.0.0.1:${port}/index.json`);
    try {
      const manager = await fetch(`http://127.0.0.1:${port}/`);
      assert.equal(manager.status, 200, 'Storybook does not open'); // К1 "Storybook се отваря"
      const live = await (await fetch(`http://127.0.0.1:${port}/index.json`)).json();
      const titles = new Set(Object.values(live.entries).map((e) => e.title));
      assert.ok(titles.has('shared/ui/Button'), `no "Button" in the group "shared/ui": ${[...titles].join(', ')}`); // К1
      assert.ok(titles.has('shared/ui/Badge'), `no "Badge" in the group "shared/ui": ${[...titles].join(', ')}`); // К1
    } finally {
      stop(dev);
    }
  });

  test('К2: the stories of Button show every variant and every size of button.tsx', async () => {
    const shown = await classListsOf('shared/ui/Button', 'button');
    const has = (classes) => shown.some((list) => classes.every((c) => list.includes(c)));
    for (const group of ['variant', 'size']) {
      for (const { name, classes } of cvaChoices('button.tsx', group)) {
        assert.ok(has(classes), `no story of Button shows ${group}="${name}" (К2)`);
      }
    }
  });

  test('К2: a story is on the grey canvas of the app, in its font, and the main button is an orange pill', async () => {
    const [story] = storiesOf('shared/ui/Button');
    assert.ok(story, 'there is no story with the title "shared/ui/Button"');
    const page = await openStory(story.id);
    const seen = await page.evaluate(() => {
      const main = document.querySelector('#storybook-root button.bg-primary');
      const css = main ? getComputedStyle(main) : null;
      return {
        canvas: getComputedStyle(document.body).backgroundColor,
        font: getComputedStyle(document.body).fontFamily,
        // The font file itself came, not a fallback of the system.
        fontLoaded: [...document.fonts].some((f) => f.family.replaceAll('"', '') === 'Onest' && f.status === 'loaded'),
        lang: document.documentElement.lang,
        main: css && { background: css.backgroundColor, color: css.color, radius: Number.parseFloat(css.borderRadius), height: main.offsetHeight },
      };
    });
    await page.close();
    assert.equal(seen.canvas, themeRgb('canvas'), 'the story is not on bg-canvas (К2)');
    assert.match(seen.font, /^"?Onest"?,/, 'the story is not in the font of the app (К2)');
    assert.ok(seen.fontLoaded, 'the font file of Onest did not load in Storybook (К2)');
    assert.equal(seen.lang, 'bg', 'the page of a story is not lang="bg", as index.html of the app is');
    assert.ok(seen.main, 'the first story of Button has no main (bg-primary) button (К2)');
    assert.equal(seen.main.background, themeRgb('primary'), 'the main button is not the orange of --primary (К2)');
    assert.equal(seen.main.color, 'rgb(255, 255, 255)', 'the text of the main button is not white (К2)');
    assert.ok(seen.main.radius >= seen.main.height / 2, 'the main button is not a pill (К2)');
  });

  test('К2 (Badge, "Какво правим" 4): the stories of Badge show every variant of badge.tsx', async () => {
    const shown = await classListsOf('shared/ui/Badge', '[data-slot="badge"]');
    for (const { name, classes } of cvaChoices('badge.tsx', 'variant')) {
      assert.ok(shown.some((list) => classes.every((c) => list.includes(c))), `no story of Badge shows variant="${name}"`);
    }
  });

  test('К3: `pnpm --filter @invoicely/web build-storybook` ends without an error and writes Storybook', () => {
    assert.equal(build.status, 0); // К3 "командата завършва без грешка"
    for (const f of ['index.html', 'iframe.html', 'index.json']) assert.ok(existsSync(join(outDir, f)), `the build has no ${f} (К3)`);
  });

  test('К4: in a browser every story of the built Storybook is drawn and axe finds nothing serious or critical', async () => {
    const stories = Object.values(index.entries).filter((e) => e.type === 'story');
    assert.ok(stories.length > 0, 'the built Storybook has no story');
    const lines = [];
    for (const story of stories) {
      const page = await openStory(story.id);
      const { violations } = await new AxeBuilder({ page }).analyze();
      for (const v of violations) {
        if (v.impact !== 'serious' && v.impact !== 'critical') continue;
        lines.push(`${story.importPath} › ${story.name}: ${v.impact} ${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`);
      }
      await page.close();
    }
    assert.deepEqual(lines, []); // К4
  });

  test('К6: bg-firm-1 … bg-firm-8 are the eight colours of the firms of the prototype', async () => {
    const seen = {};
    for (const story of storiesOf('shared/ui/Theme')) {
      const page = await openStory(story.id);
      for (let i = 1; i <= 8; i += 1) {
        const el = page.locator(`#storybook-root .bg-firm-${i}`).first();
        if ((await el.count()) > 0) seen[i] = await el.evaluate((node) => getComputedStyle(node).backgroundColor);
      }
      await page.close();
    }
    FIRM.forEach((hex, n) => {
      assert.equal(seen[n + 1], cssRgb(hex), `bg-firm-${n + 1} is not ${hex} (К6)`);
    });
  });

  test('К6: bg-hot is a gradient from #c4511a to #b04617, and white text on both ends is at least 4.5:1', async () => {
    let image;
    let color;
    for (const story of storiesOf('shared/ui/Theme')) {
      const page = await openStory(story.id);
      const el = page.locator('#storybook-root .bg-hot').first();
      if ((await el.count()) > 0) {
        ({ image, color } = await el.evaluate((node) => ({ image: getComputedStyle(node).backgroundImage, color: getComputedStyle(node).color })));
      }
      await page.close();
    }
    assert.ok(image, 'no story with the title "shared/ui/Theme" shows an element with the class bg-hot (К6)');
    const from = image.indexOf(cssRgb(HOT[0]));
    const to = image.indexOf(cssRgb(HOT[1]));
    assert.match(image, /^linear-gradient\(/, `bg-hot is not a gradient: ${image} (К6)`);
    assert.ok(from > 0 && to > from, `bg-hot does not go from ${HOT[0]} to ${HOT[1]}: ${image} (К6)`);
    assert.equal(color, 'rgb(255, 255, 255)', 'the example of bg-hot does not show white text on it');
    for (const hex of HOT) {
      assert.ok(contrastWithWhite(hex) >= 4.5, `white on ${hex} is ${contrastWithWhite(hex).toFixed(2)}:1, below 4.5:1 (К6)`);
    }
  });
});

// -----------------------------------------------------------------------------------------------------------------

const STORY_FILE = /\.stories\.tsx?$/;

// ESLint over `code` as if it were a new story file in shared/ui (nothing is written to disk); the ids of the rules
// it breaks.
function lintProbe(code) {
  const res = spawnSync('pnpm', ['exec', 'eslint', '--stdin', '--stdin-filename', 'apps/web/src/shared/ui/inv212-probe.stories.tsx', '--format', 'json'], {
    cwd: root, encoding: 'utf8', env: QUIET, timeout: 180_000, input: code,
  });
  assert.ok(res.stdout.trim().startsWith('['), `ESLint did not answer:\n${res.stdout}\n${res.stderr}`);
  return JSON.parse(res.stdout).flatMap((r) => r.messages).map((m) => m.ruleId);
}

describe('INV-212: the stories stay out of the app and inside the checks', () => {
  test('К7: `pnpm --filter @invoicely/web build` has no story and no file of Storybook', () => {
    // Built into a temp folder, so it never races the other e2e files that build apps/web/dist.
    const outDir = mkdtempSync(join(tmpdir(), 'invoicely-inv212-web-'));
    try {
      execFileSync('pnpm', [...WEB, 'build', '--outDir', outDir, '--emptyOutDir'], {
        cwd: root, encoding: 'utf8', timeout: 300_000, stdio: ['ignore', 'pipe', 'pipe'],
      });
      const files = walk(outDir);
      assert.ok(files.some((f) => f.endsWith('index.html')), 'the build wrote no index.html');
      const named = files.filter((f) => /stor(y|ies)/i.test(relative(outDir, f)));
      assert.deepEqual(named, [], 'the build has a file of Storybook or of a story (К7)');
      // What only a story or Storybook itself would bring: the name, the title of a story, the address of its page.
      const SIGNS = /storybook|shared\/ui\/(Button|Badge|Theme)|\.stories\b|iframe\.html/i;
      const withSigns = files.filter((f) => /\.(m?js|css|html|json)$/.test(f) && SIGNS.test(readFileSync(f, 'utf8')));
      assert.deepEqual(withSigns.map((f) => relative(outDir, f)), [], 'code of a story or of Storybook in the build (К7)');
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  test('К7: no file of the app imports a story or Storybook', () => {
    const hits = [];
    for (const f of walk(webSrc).filter((x) => /\.(ts|tsx)$/.test(x) && !STORY_FILE.test(x) && !/\.test\.tsx?$/.test(x))) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (/\b(from|import)\b.*['"][^'"]*(\.stories|storybook)[^'"]*['"]/.test(line)) hits.push(`${rel(f)}:${i + 1}: ${line.trim()}`);
      });
    }
    assert.deepEqual(hits, [], 'a file of the app imports a story or Storybook (К7)');
  });

  test('К8: `pnpm lint` reads the story files: ESLint passes on them and catches an error in one', () => {
    const stories = walk(webSrc).filter((f) => STORY_FILE.test(f)).map(rel);
    assert.ok(stories.length > 0, 'there is no story file under apps/web/src');
    const clean = spawnSync('pnpm', ['exec', 'eslint', '--max-warnings', '0', ...stories, 'apps/web/.storybook'], {
      cwd: root, encoding: 'utf8', env: QUIET, timeout: 180_000,
    });
    assert.equal(clean.status, 0, `ESLint fails on the stories (К8):\n${clean.stdout}\n${clean.stderr}`);
    // A probe that is not written to disk: were the stories ignored, ESLint would say nothing about it.
    const rules = lintProbe('export const probe: any = 1;\n');
    assert.ok(rules.includes('@typescript-eslint/no-explicit-any'), `ESLint does not check a story file (К8): ${rules.join(', ')}`);
  });

  // Yoan: "въобще да не се пишат някакви рандъм пиксели или рандъм стойности по редовете". A story lives in shared/ui,
  // where the shadcn files may use arbitrary values and style; a story is laid out like a screen, so it may not.
  test('К8: in a story file an arbitrary Tailwind value or an inline style fails `pnpm lint`; classes of the theme pass', () => {
    const arbitrary = lintProbe('export const Probe = () => <div className="flex w-[13px] gap-2" />;\n');
    assert.ok(arbitrary.includes('invoicely/no-arbitrary-tailwind-values'), `w-[13px] in a story lints clean (К8): ${arbitrary.join(', ')}`);
    const style = lintProbe('export const Probe = () => <div style={{ gap: 8 }} />;\n');
    assert.ok(style.includes('no-restricted-syntax'), `style={{…}} in a story lints clean (К8): ${style.join(', ')}`);
    const clean = lintProbe('export const Probe = () => <div className="flex max-w-sm gap-2 bg-canvas p-card" />;\n');
    assert.deepEqual(clean, [], 'a story with the classes of the theme does not lint clean (control)');
  });

  test('К8: `pnpm typecheck` reads the story files and the configuration of Storybook', () => {
    const listed = spawnSync('pnpm', [...WEB, 'exec', 'tsc', '--noEmit', '-p', 'tsconfig.json', '--listFilesOnly'], {
      cwd: root, encoding: 'utf8', env: QUIET, timeout: 180_000, maxBuffer: 64 * 1024 * 1024,
    });
    assert.equal(listed.status, 0, `tsc could not list the files of apps/web:\n${listed.stderr}`);
    const files = new Set(listed.stdout.split('\n').map((l) => l.trim()));
    const expected = [
      ...walk(webSrc).filter((f) => STORY_FILE.test(f)),
      ...walk(join(webDir, '.storybook')).filter((f) => /\.tsx?$/.test(f)),
    ];
    assert.ok(expected.length >= 3, 'the story files and the configuration of Storybook are missing');
    for (const f of expected) assert.ok(files.has(f), `tsc of apps/web does not check ${rel(f)} (К8)`);
  });
});
