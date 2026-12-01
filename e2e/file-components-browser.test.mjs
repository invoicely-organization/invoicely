// INV-105: FileViewer and FileDropzone in a real browser (Playwright, ADR-001 §9, §13, §15, §16, §17): К1–К7 (pdf.js, the
// size on the screen, zoom, rotation, download, the expired address, the skeleton, the separate chunk of pdf.js), К10
// (the phone at 375 px) and К11 (the keyboard, the visible focus, axe). К8 and К9 are unit tests next to the component
// (apps/web/src/shared/components/file-dropzone.test.tsx); К12 and К13 are in e2e/file-components-rules.test.mjs.
//
// The components are not on a screen yet (INV-123 and INV-137 put them there), so the test writes a small page that uses
// them, builds it with the Vite config of apps/web and serves it with `vite preview`. The page lives in
// apps/web/.e2e-inv105-*/ (git-ignored, ignored by ESLint, removed after the run). The files are small made-up files
// built here ("Готово е": „малки измислени файлове, направени в самия тест“): a PDF of 3 pages of different shapes
// (portrait 595×842, landscape 842×595, square 600×600, so the page on the screen is known by its shape), a PNG and a
// JPG of 400×300 px with a red top-left quarter (so the rotation is known by where the red corner is). The signed
// addresses are made up too (https://files.invoicely.test/...) and answered by Playwright's route.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/shared/components/index.ts exports `FileViewer` and `FileDropzone` with the props in the unit tests next
//   to them (file-viewer.test.tsx, file-dropzone.test.tsx): `<FileViewer file={{ name, mimeType, getUrl } | null} />`,
//   `<FileDropzone onFiles={(results) => ...} />`.
// - FileViewer shows the page or the image as the largest <canvas> or <img> inside it. „По ширина“ fits the width of the
//   element FileViewer is put in (here 640 px); for an image „100%“ is its natural size (1 image px = 1 CSS px), so 50%
//   and 400% of the 400 px image are 200 px and 1600 px wide.
// - The skeleton is the Skeleton of shared/ui (`data-slot="skeleton"`).
// - The buttons have the accessible names „По ширина“, „100%“, „По-голямо“, „По-малко“, „Завърти“, „Предишна“,
//   „Следваща“, „Свали оригинала“, „Опитай пак“, „Избери файлове“, „Снимай документ“; a button that cannot act is
//   `disabled` (or `aria-disabled`).
// - "Свали оригинала" makes the browser download the file under the name from props (the address does not end with it).
// - pdf.js is pdfjs-dist; its code is recognised by the text 'GlobalWorkerOptions.workerSrc' (the main library) or
//   'Invalid PDF structure' (its worker), which minification keeps.
// - axe runs from `@axe-core/playwright` (a root devDependency since INV-100).
// The functions passed to page.evaluate run in the browser, where these globals exist:
/* global document, window, getComputedStyle, Image */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { URL, fileURLToPath, pathToFileURL } from 'node:url';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const webDir = join(root, 'apps/web');
const WAIT = 20_000;
const PANEL = 640; // the width of the element the harness puts FileViewer in

// The texts of "Какво правим" and of the criteria.
const T = {
  fitWidth: 'По ширина', // "Какво правим": „Мащаб“
  actual: '100%', // "Какво правим": „Мащаб“
  zoomIn: 'По-голямо', // "Какво правим": „Мащаб“
  zoomOut: 'По-малко', // "Какво правим": „Мащаб“
  rotate: 'Завърти', // "Какво правим": „Завъртане“
  previous: 'Предишна', // К1
  next: 'Следваща', // К1
  download: 'Свали оригинала', // К4
  noFile: 'Няма файл', // К6
  failed: 'Файлът не се зареди', // К5, К6
  retry: 'Опитай пак', // К5, К6
  choose: 'Избери файлове', // "Какво правим": „Как се избира“
  camera: 'Снимай документ', // К10
  page: (n, of) => `Страница ${n} от ${of}`, // К1: „Страница 1 от 3“
};

const PDF_MARKER = /GlobalWorkerOptions\.workerSrc|Invalid PDF structure/;

// ---------------------------------------------------------------------------------------------------------------
// Made-up files.

// A PDF with one page per [width, height] in points, each with a filled rectangle so it is not blank.
function makePdf(pages) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>'];
  const kids = pages.map((_, i) => `${3 + i * 2} 0 R`).join(' ');
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  pages.forEach(([w, h], i) => {
    const content = `0.2 0.2 0.2 rg 36 36 ${w / 2} ${h / 3} re f`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${4 + i * 2} 0 R /Resources << >> >>`);
    objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const PDF3 = makePdf([[595, 842], [842, 595], [600, 600]]); // К1: „PDF с 3 страници“
const RATIO = { p1: 842 / 595, p2: 595 / 842 }; // height / width of the pages on the screen
// К6: „PDF-ът е повреден“: the start of a PDF without its pages, its cross-reference table and its end.
const CORRUPT_PDF = Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n${'повреден '.repeat(40)}`, 'utf8');
let PNG; // 400×300, made in the browser in before()
let JPG;

// ---------------------------------------------------------------------------------------------------------------
// The page with the components. ?case= chooses what it shows.

const HARNESS_HTML = `<!doctype html>
<html lang="bg">
  <head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>INV-105</title></head>
  <body><div id="root"></div><script type="module" src="./main.tsx"></script></body>
</html>
`;

const HARNESS_CSS = `@import '../src/shared/ui/theme.css';
@source '../src';
`;

const HARNESS_TSX = `import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FileDropzone, FileViewer } from '../src/shared/components';
import './harness.css';

const kase = new URLSearchParams(window.location.search).get('case') ?? 'pdf3';
const PDF = ['faktura-telekom.pdf', 'application/pdf'];
const KINDS = {
  pdf3: PDF, both: PDF, 'expired-once': PDF, 'expired-always': PDF, corrupt: PDF, 'later-pdf': PDF,
  png: ['kasov-bon.png', 'image/png'], jpg: ['kasov-bon.jpg', 'image/jpeg'],
  'expired-once-img': ['kasov-bon.png', 'image/png'], slow: ['kasov-bon.png', 'image/png'],
};
window.__getUrlCalls = 0;
window.__skeletonAt = null;
const getUrl = async () => {
  window.__getUrlCalls += 1;
  return 'https://files.invoicely.test/obj/' + kase + '?token=probe105&n=' + window.__getUrlCalls;
};
const file = KINDS[kase] ? { name: KINDS[kase][0], mimeType: KINDS[kase][1], getUrl } : null;

new MutationObserver(() => {
  if (window.__skeletonAt === null && document.querySelector('[data-testid="panel"] [data-slot="skeleton"]')) {
    window.__skeletonAt = performance.now();
  }
}).observe(document.documentElement, { subtree: true, childList: true, attributes: true });

function Harness() {
  const [results, setResults] = useState([]);
  const [showPdf, setShowPdf] = useState(false);
  const withViewer = (kase !== 'screen' && kase !== 'later-pdf') || showPdf;
  const withDropzone = kase === 'screen' || kase === 'both' || kase === 'later-pdf';
  return (
    <main className="flex flex-col gap-4 p-4">
      <h1>Документ 0000000417 на Климатех ООД</h1>
      {kase === 'later-pdf' && !showPdf ? <button type="button" onClick={() => setShowPdf(true)}>Покажи PDF</button> : null}
      {withViewer ? <div data-testid="panel" style={{ width: ${PANEL}, height: 760 }}><FileViewer file={file} /></div> : null}
      {withDropzone ? (
        <div data-testid="dropzone">
          <FileDropzone onFiles={(r) => setResults((old) => [...old, ...r])} />
        </div>
      ) : null}
      <ul data-testid="results">
        {results.map((r, i) => <li key={i}>{r.file.name + ': ' + (r.accepted ? 'accepted' : r.reason)}</li>)}
      </ul>
    </main>
  );
}

window.__mountedAt = performance.now();
createRoot(document.getElementById('root')).render(<StrictMode><Harness /></StrictMode>);
`;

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
  const mod = await import('@axe-core/playwright');
  const AxeBuilder = mod.default ?? mod.AxeBuilder;
  return (await new AxeBuilder({ page }).analyze()).violations;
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

const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;

// The made-up files themselves, read by the pdf.js of apps/web outside the browser: if these fail, the browser tests
// below fail for the files, not for the components.
async function pdfjs() {
  const require = createRequire(join(webDir, 'package.json'));
  return import(pathToFileURL(join(dirname(require.resolve('pdfjs-dist/package.json')), 'legacy/build/pdf.mjs')).href);
}

test('К1, К6 (the made-up files): the PDF has 3 pages (595×842, 842×595, 600×600) and the damaged PDF does not open', { timeout: 60_000 }, async () => {
  const { getDocument } = await pdfjs();
  const task = getDocument({ data: new Uint8Array(PDF3), verbosity: 0 });
  const doc = await task.promise;
  assert.equal(doc.numPages, 3); // К1: „PDF с 3 страници“
  const sizes = [];
  for (let i = 1; i <= 3; i++) {
    const v = (await doc.getPage(i)).getViewport({ scale: 1 });
    sizes.push([v.width, v.height]);
  }
  assert.deepEqual(sizes, [[595, 842], [842, 595], [600, 600]]);
  await task.destroy();
  await assert.rejects(async () => {
    const bad = await getDocument({ data: new Uint8Array(CORRUPT_PDF), verbosity: 0 }).promise;
    await bad.getPage(1);
  }, 'the damaged PDF opens in pdf.js (К6: „PDF-ът е повреден“)');
});

describe('INV-105 in a browser: FileViewer and FileDropzone', () => {
  let browser;
  let preview;
  let base;
  let harnessDir;
  let outDir;
  let toolPage;
  let out = '';

  before(async () => {
    harnessDir = join(webDir, `.e2e-inv105-${process.pid}`);
    mkdirSync(harnessDir, { recursive: true });
    writeFileSync(join(harnessDir, 'index.html'), HARNESS_HTML);
    writeFileSync(join(harnessDir, 'harness.css'), HARNESS_CSS);
    writeFileSync(join(harnessDir, 'main.tsx'), HARNESS_TSX);
    outDir = mkdtempSync(join(tmpdir(), 'invoicely-inv105-web-'));
    try {
      execFileSync('pnpm', ['exec', 'vite', 'build', harnessDir, '--config', join(webDir, 'vite.config.ts'), '--outDir', outDir, '--emptyOutDir'], {
        cwd: webDir,
        env: { ...process.env, VITE_API_URL: 'https://invoicely-api-probe105.example.bg' },
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 300_000,
      });
    } catch (e) {
      assert.fail(`the page with the components does not build (are FileViewer and FileDropzone exported from shared/components?):\n${String(e.stderr ?? e).slice(-3000)}`);
    }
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
    assert.ok(up, `vite preview did not serve the page on ${base}; it printed:\n${out.slice(-3000)}`);
    browser = await (await loadPlaywright()).launch();

    // The images: 400×300, blue, with a red top-left quarter.
    toolPage = await (await browser.newContext()).newPage();
    const made = await toolPage.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 400;
      c.height = 300;
      const g = c.getContext('2d');
      g.fillStyle = 'rgb(0, 0, 255)';
      g.fillRect(0, 0, 400, 300);
      g.fillStyle = 'rgb(255, 0, 0)';
      g.fillRect(0, 0, 200, 150);
      return { png: c.toDataURL('image/png').split(',')[1], jpg: c.toDataURL('image/jpeg', 0.95).split(',')[1] };
    });
    PNG = Buffer.from(made.png, 'base64');
    JPG = Buffer.from(made.jpg, 'base64');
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
    if (harnessDir) rmSync(harnessDir, { recursive: true, force: true });
  });

  // The made-up signed addresses: https://files.invoicely.test/obj/<case>?token=probe105&n=<the call of getUrl>.
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };
  async function answer(route, hits, gate) {
    const req = route.request();
    const url = new URL(req.url());
    const kase = url.pathname.split('/').pop();
    const n = Number(url.searchParams.get('n'));
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    hits.push({ kase, n });
    const ok = (body, type) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': type }, body });
    const forbidden = () => route.fulfill({ status: 403, headers: { ...CORS, 'content-type': 'application/xml' }, body: '<Error><Code>AccessDenied</Code><Message>Request has expired</Message></Error>' });
    switch (kase) {
      case 'png':
        return ok(PNG, 'image/png');
      case 'jpg':
        return ok(JPG, 'image/jpeg');
      case 'expired-once':
        return n === 1 ? forbidden() : ok(PDF3, 'application/pdf');
      case 'expired-once-img':
        return n === 1 ? forbidden() : ok(PNG, 'image/png');
      case 'expired-always':
        return forbidden();
      case 'corrupt':
        return ok(CORRUPT_PDF, 'application/pdf');
      case 'slow':
        await Promise.race([gate.promise, sleep(8000)]);
        return ok(PNG, 'image/png');
      default:
        return ok(PDF3, 'application/pdf');
    }
  }

  async function open(kase, { width = 1280, height = 900 } = {}) {
    const context = await browser.newContext({ locale: 'bg-BG', timezoneId: 'Europe/Sofia', viewport: { width, height }, acceptDownloads: true });
    const hits = [];
    let release;
    const gate = { promise: new Promise((r) => (release = r)) };
    await context.route('https://files.invoicely.test/**', (route) => answer(route, hits, gate));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${base}/?case=${kase}`);
    try {
      await page.locator('main h1').waitFor({ state: 'visible', timeout: WAIT });
    } catch {
      assert.fail(`the page with the components did not render: ${errors.join('; ')}`);
    }
    return { context, page, hits, release, errors };
  }

  const getUrlCalls = (page) => page.evaluate(() => window.__getUrlCalls);
  const button = (page, name) => page.getByRole('button', { name, exact: true });

  // The page or the image on the screen: the largest visible <canvas> or loaded <img> in the panel.
  const shown = (page) =>
    page.evaluate(() => {
      const panel = document.querySelector('[data-testid="panel"]');
      if (!panel) return null;
      const all = [...panel.querySelectorAll('canvas, img')]
        .filter((e) => getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none')
        .filter((e) => e.tagName !== 'IMG' || (e.complete && e.naturalWidth > 0))
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 20 && r.height > 20)
        .sort((a, b) => b.width * b.height - a.width * a.height);
      const r = all[0];
      return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
    });

  async function until(page, read, ok, what, timeout = WAIT) {
    const deadline = Date.now() + timeout;
    let last;
    while (Date.now() < deadline) {
      last = await read(page);
      if (last !== null && last !== undefined && ok(last)) return last;
      await sleep(150);
    }
    assert.fail(`${what}; last seen: ${JSON.stringify(last)}`);
  }

  const fitsWidth = (b) => b.w >= PANEL * 0.85 && b.w <= PANEL + 1;
  const ratioIs = (b, r) => Math.abs(b.h / b.w - r) < 0.05;

  async function clickWhileEnabled(page, name, times) {
    for (let i = 0; i < times; i++) {
      const b = button(page, name);
      if (await b.isDisabled()) return;
      await b.click();
      await sleep(80);
    }
  }

  // Which quarter of the shown image is red: 'TL', 'TR', 'BR' or 'BL' (from a screenshot of the viewport).
  async function redCorner(page) {
    const b = await shown(page);
    if (b === null) return null;
    const shot = (await page.screenshot()).toString('base64');
    const points = [[b.x + b.w * 0.25, b.y + b.h * 0.25], [b.x + b.w * 0.75, b.y + b.h * 0.25], [b.x + b.w * 0.75, b.y + b.h * 0.75], [b.x + b.w * 0.25, b.y + b.h * 0.75]];
    const px = await toolPage.evaluate(async ({ shot: s, points: pts }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${s}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      return pts.map(([x, y]) => Array.from(g.getImageData(Math.round(x), Math.round(y), 1, 1).data));
    }, { shot, points });
    const red = px.map(([r, , bl]) => r > 180 && bl < 100);
    if (red.filter(Boolean).length !== 1) return { corner: null, box: b, px };
    return { corner: ['TL', 'TR', 'BR', 'BL'][red.indexOf(true)], box: b };
  }

  // ADR-001 §16 "Фокусът се вижда": the focused element (or its parents) looks different from the same element without
  // focus, and matches :focus-visible.
  async function focusIsVisible(page) {
    const sig = () =>
      page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const one = (n) => {
          const cs = getComputedStyle(n);
          return [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.boxShadow, cs.borderTopColor, cs.backgroundColor].join('|');
        };
        return { sig: [el, el.parentElement, el.parentElement?.parentElement].filter(Boolean).map(one).join(' / '), visible: el.matches(':focus-visible') };
      });
    await sleep(250);
    const focused = await sig();
    if (focused === null) return false;
    const handle = await page.evaluateHandle(() => document.activeElement);
    await handle.evaluate((el) => el.blur());
    await sleep(250);
    const unfocused = await handle.evaluate((el) => {
      const one = (n) => {
        const cs = getComputedStyle(n);
        return [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.boxShadow, cs.borderTopColor, cs.backgroundColor].join('|');
      };
      return [el, el.parentElement, el.parentElement?.parentElement].filter(Boolean).map(one).join(' / ');
    });
    await handle.evaluate((el) => el.focus());
    await sleep(100);
    return focused.visible && focused.sig !== unfocused;
  }

  const focusedName = (page) =>
    page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return '';
      const by = el.getAttribute('aria-labelledby');
      const labelled = by ? by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '';
      return (el.getAttribute('aria-label') || labelled || el.textContent || el.getAttribute('title') || '').trim();
    });

  // Before a key that opens the choice of files. Playwright sees a choice of files only while Chromium is told to hand
  // it over (Page.setInterceptFileChooserDialog), and it tells Chromium so when the first 'filechooser' listener is
  // added, without waiting for the answer. A key pressed in the same step can reach the page first: the component then
  // opens the choice of files, headless Chromium (which has no window for it) cancels it at once, and no 'filechooser'
  // ever comes. That was the failure in CI on 01.12.2026: on a slow machine the key won this race in about half of the
  // tries. So: add a listener that stays for the life of the page, then make one round trip to the page. The round trip
  // travels the same DevTools channel after the command, so when it returns the command is in force. (A click needs
  // none of this: before a click Playwright itself makes several such round trips.)
  async function handFileChoosersToTheTest(page) {
    page.on('filechooser', () => {});
    await page.evaluate(() => undefined);
  }

  // -------------------------------------------------------------------------------------------------------------
  // К1

  test('К1: a PDF of 3 pages shows the first page fitted to the width of the panel and „Страница 1 от 3“; „Предишна“ is inactive; „Следваща“ shows the second', { timeout: 120_000 }, async () => {
    const { context, page } = await open('pdf3');
    try {
      const first = await until(page, shown, (b) => fitsWidth(b) && ratioIs(b, RATIO.p1), 'the first (portrait) page is not shown fitted to the 640 px panel'); // К1: „първата по ширина на панела“
      assert.ok(fitsWidth(first));
      await page.getByText(T.page(1, 3), { exact: true }).waitFor({ state: 'visible', timeout: WAIT }); // К1: „Страница 1 от 3“
      assert.equal(await button(page, T.previous).isDisabled(), true, '„Предишна“ is active on the first page'); // К1: „на първата „Предишна“ е неактивен“

      await button(page, T.next).click(); // К1: „„Следваща“ показва втората“
      await page.getByText(T.page(2, 3), { exact: true }).waitFor({ state: 'visible', timeout: WAIT });
      await until(page, shown, (b) => ratioIs(b, RATIO.p2), 'after „Следваща“ the second (landscape) page is not shown'); // К1
      assert.equal(await button(page, T.previous).isDisabled(), false, '„Предишна“ is still inactive on the second page');
    } finally {
      await context.close();
    }
  });

  // -------------------------------------------------------------------------------------------------------------
  // К2

  for (const [kase, name] of [['jpg', 'JPG'], ['png', 'PNG']]) {
    test(`К2: a ${name} is shown fitted to the width of the panel, without page buttons`, { timeout: 120_000 }, async () => {
      const { context, page } = await open(kase);
      try {
        await until(page, shown, (b) => fitsWidth(b) && ratioIs(b, 300 / 400), `the ${name} is not shown fitted to the 640 px panel`); // К2: „показва снимката по ширина“
        assert.equal(await button(page, T.previous).count(), 0, '„Предишна“ is there for an image'); // К2: „бутони за страници няма“
        assert.equal(await button(page, T.next).count(), 0, '„Следваща“ is there for an image'); // К2
        assert.equal(await page.getByText(/Страница \d+ от \d+/).count(), 0, '„Страница … от …“ is there for an image'); // "Какво правим": „при един лист ги няма“
      } finally {
        await context.close();
      }
    });
  }

  // -------------------------------------------------------------------------------------------------------------
  // К3

  test('К3: „По-голямо“, „По-малко“, „100%“ and „По ширина“ change the zoom and keep it within 50% to 400%', { timeout: 180_000 }, async () => {
    const { context, page } = await open('png');
    try {
      const fit = await until(page, shown, fitsWidth, 'the image is not shown fitted to the width at the start'); // "Какво правим": „По ширина“ по подразбиране

      await button(page, T.actual).click();
      await until(page, shown, (b) => near(b.w, 400) && near(b.h, 300), '„100%“ does not show the 400×300 image at 400×300'); // К3: „100%“

      await button(page, T.zoomIn).click();
      await until(page, shown, (b) => b.w > 402, '„По-голямо“ does not make the image larger'); // К3: „мащабът се сменя“
      await clickWhileEnabled(page, T.zoomIn, 30);
      await sleep(400);
      const max = await shown(page);
      assert.ok(near(max.w, 1600) && near(max.h, 1200), `after many „По-голямо“ the image is ${max.w}×${max.h}, not 400% (1600×1200)`); // К3: „не излиза извън ... 400%“

      await clickWhileEnabled(page, T.zoomOut, 1);
      await until(page, shown, (b) => b.w < 1598, '„По-малко“ does not make the image smaller'); // К3
      await clickWhileEnabled(page, T.zoomOut, 40);
      await sleep(400);
      const min = await shown(page);
      assert.ok(near(min.w, 200) && near(min.h, 150), `after many „По-малко“ the image is ${min.w}×${min.h}, not 50% (200×150)`); // К3: „не излиза извън 50%“

      await button(page, T.fitWidth).click();
      await until(page, shown, (b) => near(b.w, fit.w) && near(b.h, fit.h), '„По ширина“ does not bring back the width of the panel'); // К3: „По ширина“
    } finally {
      await context.close();
    }
  });

  test('К3: „Завърти“ turns the file 90° clockwise each time; after four presses it is in its starting position', { timeout: 180_000 }, async () => {
    const { context, page } = await open('png');
    try {
      await until(page, shown, fitsWidth, 'the image is not shown');
      await button(page, T.actual).click(); // a size that fits the panel in both positions
      const start = await until(page, shown, (b) => near(b.w, 400) && near(b.h, 300), 'the image is not shown at 100%');
      await sleep(300);
      assert.equal((await redCorner(page))?.corner, 'TL', 'the red quarter of the made-up image is not top-left at the start');

      // "Какво правим": „на 90° по часовника при всяко натискане“: 90°, 180°, 270°, then 0° again (К3).
      const steps = [['TR', true], ['BR', false], ['BL', true], ['TL', false]];
      for (const [i, [corner, portrait]] of steps.entries()) {
        await button(page, T.rotate).click();
        const seen = await until(
          page,
          redCorner,
          (r) => r.corner === corner && (portrait ? r.box.h > r.box.w : r.box.w > r.box.h),
          `after ${i + 1} × „Завърти“ the red quarter is not ${corner} (${90 * (i + 1)}° clockwise)`,
        );
        assert.equal(seen.corner, corner);
      }
      const end = await shown(page);
      // К3: „Когато натисна „Завърти“ четири пъти, тогава файлът е пак в началното положение.“
      assert.ok(near(end.w, start.w) && near(end.h, start.h), `after four presses the image is ${end.w}×${end.h}, not ${start.w}×${start.h}`);
    } finally {
      await context.close();
    }
  });

  // -------------------------------------------------------------------------------------------------------------
  // К4

  test('К4: „Свали оригинала“ downloads the file under the name from props (faktura-telekom.pdf)', { timeout: 120_000 }, async () => {
    const { context, page } = await open('pdf3');
    try {
      await page.getByText(T.page(1, 3), { exact: true }).waitFor({ state: 'visible', timeout: WAIT });
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: WAIT }), button(page, T.download).click()]);
      assert.equal(download.suggestedFilename(), 'faktura-telekom.pdf'); // К4: „с името от props (faktura-telekom.pdf)“
      const saved = readFileSync(await download.path());
      assert.ok(saved.equals(PDF3), 'the downloaded file is not the original PDF'); // К4: „се сваля файлът“
    } finally {
      await context.close();
    }
  });

  // -------------------------------------------------------------------------------------------------------------
  // К5

  test('К5: when the address of a PDF answers 403 (expired), FileViewer calls getUrl() once more and shows the file', { timeout: 120_000 }, async () => {
    const { context, page, hits } = await open('expired-once');
    try {
      await page.getByText(T.page(1, 3), { exact: true }).waitFor({ state: 'visible', timeout: WAIT }); // К5: „показва файла“
      await until(page, shown, (b) => ratioIs(b, RATIO.p1), 'the PDF is not shown after the second address');
      assert.equal(await getUrlCalls(page), 2); // К5: „вика getUrl() още веднъж“
      assert.deepEqual([...new Set(hits.map((h) => h.n))], [1, 2], `the addresses asked: ${JSON.stringify(hits)}`);
      assert.equal(await page.getByText(T.failed).count(), 0, '„Файлът не се зареди“ is shown although the second address works');
    } finally {
      await context.close();
    }
  });

  test('К5: when the address of an image answers 403 (expired), FileViewer calls getUrl() once more and shows the image', { timeout: 120_000 }, async () => {
    const { context, page } = await open('expired-once-img');
    try {
      await until(page, shown, (b) => ratioIs(b, 300 / 400), 'the image is not shown after the second address'); // К5: „показва файла“
      assert.equal(await getUrlCalls(page), 2); // К5: „вика getUrl() още веднъж“
    } finally {
      await context.close();
    }
  });

  test('К5: when the second address fails too, it says „Файлът не се зареди“ with „Опитай пак“ and makes no third try by itself', { timeout: 120_000 }, async () => {
    const { context, page } = await open('expired-always');
    try {
      await page.getByText(T.failed).first().waitFor({ state: 'visible', timeout: WAIT }); // К5: „пише „Файлът не се зареди““
      await button(page, T.retry).waitFor({ state: 'visible', timeout: WAIT }); // К5: „с „Опитай пак““
      await sleep(3000);
      assert.equal(await getUrlCalls(page), 2); // К5: „трети опит сам не прави“
      await button(page, T.retry).click(); // ADR-001 §13: „Опитай пак“ tries again
      await until(page, getUrlCalls, (n) => n >= 3, '„Опитай пак“ does not ask getUrl() for a new address');
    } finally {
      await context.close();
    }
  });

  // -------------------------------------------------------------------------------------------------------------
  // К6

  test('К6: while the file is still downloading, a skeleton is shown after 200 ms (not before)', { timeout: 120_000 }, async () => {
    const { context, page, release } = await open('slow');
    try {
      await sleep(1500); // the file is held by the route for 8 s
      const skeletons = await page.locator('[data-testid="panel"] [data-slot="skeleton"]').count();
      assert.ok(skeletons > 0, 'no Skeleton of shared/ui in FileViewer while the file is downloading'); // К6: „след 200 ms има скелет“
      const { mountedAt, skeletonAt } = await page.evaluate(() => ({ mountedAt: window.__mountedAt, skeletonAt: window.__skeletonAt }));
      // ADR-001 §13: „се показва след 200 ms, за да не мига“ (150: the margin for the time between the start and the mount)
      assert.ok(skeletonAt - mountedAt >= 150, `the skeleton appeared ${Math.round(skeletonAt - mountedAt)} ms after the start, before 200 ms`);
      release();
      await until(page, shown, (b) => ratioIs(b, 300 / 400), 'the image is not shown after the download ends');
      assert.equal(await page.locator('[data-testid="panel"] [data-slot="skeleton"]').count(), 0, 'the skeleton stays after the file is shown');
    } finally {
      await context.close();
    }
  });

  test('К6: without a file it says „Няма файл“', { timeout: 60_000 }, async () => {
    const { context, page } = await open('none');
    try {
      await page.getByText(T.noFile, { exact: true }).waitFor({ state: 'visible', timeout: WAIT }); // К6: „пише „Няма файл““
      assert.equal(await getUrlCalls(page), 0);
    } finally {
      await context.close();
    }
  });

  test('К6: a damaged PDF says „Файлът не се зареди“ with „Опитай пак“', { timeout: 60_000 }, async () => {
    const { context, page } = await open('corrupt');
    try {
      await page.getByText(T.failed).first().waitFor({ state: 'visible', timeout: WAIT }); // К6: „пише „Файлът не се зареди““
      await button(page, T.retry).waitFor({ state: 'visible', timeout: WAIT }); // К6: „с „Опитай пак““
    } finally {
      await context.close();
    }
  });

  // -------------------------------------------------------------------------------------------------------------
  // К7

  function builtEntryFiles() {
    const html = readFileSync(join(outDir, 'index.html'), 'utf8');
    const refs = [...html.matchAll(/<script[^>]+src="([^"]+)"|<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"|<link[^>]+href="([^"]+)"[^>]+rel="modulepreload"/g)]
      .map((m) => m[1] ?? m[2] ?? m[3])
      .filter((r) => r && !/^https?:/.test(r));
    return refs.map((r) => join(outDir, r.replace(/^\//, '')));
  }

  test('К7: in the build, pdf.js is not in the start files of a page that imports shared/components; it is in a separate file', () => {
    const entry = builtEntryFiles();
    assert.ok(entry.length > 0 && entry.every((f) => existsSync(f)), `the start files of the build were not found: ${JSON.stringify(entry)}`);
    const withPdf = entry.filter((f) => PDF_MARKER.test(readFileSync(f, 'utf8')));
    assert.deepEqual(withPdf, [], 'pdf.js is in the start files (ADR-001 §15: „pdf.js отделно“)'); // К7: „той е в отделен файл“
    const assets = join(outDir, 'assets');
    const separate = readdirSync(assets).filter((f) => /\.m?js$/.test(f) && PDF_MARKER.test(readFileSync(join(assets, f), 'utf8')));
    assert.ok(separate.length > 0, 'no separate file of the build has pdf.js in it'); // К7
  });

  test('К7: a screen without FileViewer does not download pdf.js; the first PDF shown downloads it', { timeout: 120_000 }, async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.route('https://files.invoicely.test/**', (route) => answer(route, [], { promise: Promise.resolve() }));
    const page = await context.newPage();
    const scripts = [];
    page.on('response', (r) => {
      if (r.request().resourceType() === 'script' || /\.m?js(\?|$)/.test(new URL(r.url()).pathname)) {
        scripts.push(r.text().then((text) => ({ url: r.url(), text }), () => ({ url: r.url(), text: '' })));
      }
    });
    try {
      await page.goto(`${base}/?case=later-pdf`, { waitUntil: 'networkidle' });
      await page.locator('main h1').waitFor({ state: 'visible', timeout: WAIT });
      await button(page, T.choose).waitFor({ state: 'visible', timeout: WAIT }); // the screen shows FileDropzone, no FileViewer
      await sleep(1000);
      const before = await Promise.all(scripts);
      assert.ok(before.length > 0, 'no script was seen');
      assert.deepEqual(before.filter((s) => PDF_MARKER.test(s.text)).map((s) => s.url), []); // К7: „pdf.js не е изтеглен“

      await page.getByRole('button', { name: 'Покажи PDF' }).click();
      await page.getByText(T.page(1, 3), { exact: true }).waitFor({ state: 'visible', timeout: WAIT });
      const all = await Promise.all(scripts);
      const firstUrls = new Set(before.map((s) => s.url));
      const pdfFiles = all.filter((s) => !firstUrls.has(s.url) && PDF_MARKER.test(s.text)).map((s) => s.url);
      assert.ok(pdfFiles.length > 0, 'showing the PDF did not download a separate file with pdf.js'); // К7: „се тегли при първото показване на PDF“
    } finally {
      await context.close();
    }
  });

  // -------------------------------------------------------------------------------------------------------------
  // К10

  test('К10: at 375 px the button is „Снимай документ“, its field has `capture` and takes photos, and nothing is wider than the screen', { timeout: 120_000 }, async () => {
    const { context, page } = await open('screen', { width: 375, height: 812 });
    try {
      const camera = button(page, T.camera);
      await camera.waitFor({ state: 'visible', timeout: WAIT }); // К10: „бутонът е „Снимай документ““
      const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: WAIT }), camera.click()]);
      const input = chooser.element();
      assert.notEqual(await input.getAttribute('capture'), null, 'the field of „Снимай документ“ has no `capture`'); // К10: „полето за избор е с capture“
      assert.match((await input.getAttribute('accept')) ?? '', /image\//, 'the field of „Снимай документ“ does not take photos'); // К10: „приема снимки“
      await chooser.setFiles({ name: 'snimka-kasov-bon.jpg', mimeType: 'image/jpeg', buffer: JPG });
      await page.getByText('snimka-kasov-bon.jpg: accepted').waitFor({ state: 'visible', timeout: WAIT }); // the photo comes back accepted

      const widths = await page.evaluate(() => {
        const zone = document.querySelector('[data-testid="dropzone"]');
        const right = Math.max(0, ...[...(zone?.querySelectorAll('*') ?? [])].map((e) => e.getBoundingClientRect().right));
        return { scroll: document.documentElement.scrollWidth, right };
      });
      assert.ok(widths.scroll <= 375, `the page scrolls sideways at 375 px (scrollWidth ${widths.scroll})`); // К10; ADR-001 §17
      assert.ok(widths.right <= 375, `FileDropzone reaches ${widths.right} px on a 375 px screen`); // К10: „не излиза извън ширината на екрана“
    } finally {
      await context.close();
    }
  });

  test('К10: on a computer (1280 px) the button is „Избери файлове“, not „Снимай документ“', { timeout: 60_000 }, async () => {
    const { context, page } = await open('screen');
    try {
      await button(page, T.choose).waitFor({ state: 'visible', timeout: WAIT }); // "Какво правим": бутон „Избери файлове“
      assert.equal(await button(page, T.camera).isVisible(), false, '„Снимай документ“ is shown on a computer'); // "Какво правим": „На телефон (под 768 px)“
    } finally {
      await context.close();
    }
  });

  // -------------------------------------------------------------------------------------------------------------
  // К11

  test('К11: with the keyboard only, Tab reaches every button of both components and the focus is visible on each', { timeout: 300_000 }, async () => {
    const { context, page } = await open('both');
    try {
      await page.getByText(T.page(1, 3), { exact: true }).waitFor({ state: 'visible', timeout: WAIT });
      // „Предишна“ is inactive on the first page (К1), so Tab does not stop there.
      const expected = [T.fitWidth, T.actual, T.zoomIn, T.zoomOut, T.rotate, T.next, T.download, T.choose];
      const reached = new Set();
      const problems = [];
      for (let i = 0; i < 60 && reached.size < expected.length; i++) {
        await page.keyboard.press('Tab');
        const name = await focusedName(page);
        if (expected.includes(name) && !reached.has(name)) {
          reached.add(name);
          if (!(await focusIsVisible(page))) problems.push(name);
        }
      }
      assert.deepEqual(expected.filter((n) => !reached.has(n)), [], 'Tab did not reach these buttons'); // К11: „стигам до всеки бутон с Tab“
      assert.deepEqual(problems, [], 'no visible focus on these buttons'); // К11: „фокусът се вижда“
    } finally {
      await context.close();
    }
  });

  // В карантина от 01.12.2026: в CI пада случайно (3 от 4 пускания следобед) с „Timeout … waiting for event filechooser“
  // и спира всеки PR. Причината се търси в клона fix-flaky-file-chooser-test; поправката връща теста, без повторни
  // опити. Докато е тук, К11 „Enter и интервал отварят избора на файлове“ НЕ се проверява автоматично.
  test('К11: Enter and Space on „Избери файлове“ open the choice of files', { timeout: 120_000, skip: 'в карантина: пада случайно в CI, поправя се в fix-flaky-file-chooser-test' }, async () => {
    const { context, page } = await open('screen');
    try {
      const choose = button(page, T.choose);
      await choose.waitFor({ state: 'visible', timeout: WAIT });
      await handFileChoosersToTheTest(page);
      let reached = false;
      for (let i = 0; i < 20 && !reached; i++) {
        await page.keyboard.press('Tab');
        reached = (await focusedName(page)) === T.choose;
      }
      assert.ok(reached, 'Tab did not reach „Избери файлове“');
      const [byEnter] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), page.keyboard.press('Enter')]);
      assert.ok(byEnter, 'Enter did not open the choice of files'); // К11: „Enter ... отварят избора на файлове“
      await choose.focus();
      const [bySpace] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), page.keyboard.press('Space')]);
      assert.ok(bySpace, 'Space did not open the choice of files'); // К11: „... и интервал отварят избора на файлове“
      await bySpace.setFiles([{ name: 'faktura-telekom.pdf', mimeType: 'application/pdf', buffer: PDF3 }]);
      await page.getByText('faktura-telekom.pdf: accepted').waitFor({ state: 'visible', timeout: WAIT });
    } finally {
      await context.close();
    }
  });

  test('К11: every button has a name for a screen reader and axe finds nothing "serious" or "critical" in any state', { timeout: 300_000 }, async () => {
    const found = {};
    const states = [
      ['pdf and dropzone', 'both', (p) => p.getByText(T.page(1, 3), { exact: true }).waitFor({ state: 'visible', timeout: WAIT }), {}],
      ['image', 'png', (p) => until(p, shown, fitsWidth, 'the image is not shown'), {}],
      ['error', 'expired-always', (p) => button(p, T.retry).waitFor({ state: 'visible', timeout: WAIT }), {}],
      ['no file', 'none', (p) => p.getByText(T.noFile, { exact: true }).waitFor({ state: 'visible', timeout: WAIT }), {}],
      ['phone', 'screen', (p) => button(p, T.camera).waitFor({ state: 'visible', timeout: WAIT }), { width: 375, height: 812 }],
    ];
    for (const [label, kase, ready, size] of states) {
      const { context, page } = await open(kase, size);
      try {
        await ready(page);
        await sleep(300);
        found[label] = seriousOrCritical(await axeViolations(page)); // К11: „axe няма нарушения „serious“ или „critical““
        if (kase === 'both') {
          // К11: „всеки бутон има име за екранен четец“: the named buttons are found by their accessible names.
          for (const name of [T.fitWidth, T.actual, T.zoomIn, T.zoomOut, T.rotate, T.previous, T.next, T.download, T.choose]) {
            assert.equal(await button(page, name).count(), 1, `no single button named „${name}“`);
          }
        }
      } finally {
        await context.close();
      }
    }
    assert.deepEqual(found, { 'pdf and dropzone': [], image: [], error: [], 'no file': [], phone: [] }); // К11
  });
});
