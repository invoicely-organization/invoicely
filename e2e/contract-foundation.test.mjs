// INV-106: the contract foundation: the route registry, OpenAPI, the Orval client and MSW. This file: К1, К2, К3, К11,
// К12, К13 at repo level. К4 and К9–К11 (units) are in apps/web/src/shared/api, К5–К8 in apps/api/src/common.
//
// Contract this test assumes (the task names the folders and the commands, not the shapes; say so in the PR if it
// differs, and the test author decides):
// - A route in the registry is a plain object with the fields of "Какво правим" т. 1:
//     { name, method, path, module, access: 'read' | 'write', idempotencyKey: boolean,
//       params?, query?, body?, response, errors }
//   `path` is without /api/v1 and with {param} (К1: "GET /companies/{companyId}/samples"); `params`, `query`, `body` and
//   `response` are zod schemas; `errors` are codes of ERROR_CODES; `name` (camelCase) is the OpenAPI operationId, so
//   Orval names the function `createSample` and the hook `useListSamples`.
// - A registry module exports `routes` (an array of such routes). The real one is packages/shared/src/api/.
// - `pnpm contract:build` writes packages/shared/openapi.json and apps/web/src/shared/api/generated/ from the real
//   registry. `pnpm contract:check` exits non-zero with "Договорът е променен: пусни pnpm contract:build" when those
//   files differ from what contract:build would write, and 0 when they are current.
//   К1: "Тестът ползва примерен регистър само за теста": both commands take three environment variables that replace
//   the registry and the outputs: CONTRACT_REGISTRY (absolute path of a .ts module that exports `routes`),
//   CONTRACT_OPENAPI (absolute path of the openapi.json) and CONTRACT_CLIENT_DIR (absolute path of the generated folder).
// - The generated client calls the request wrapper `apiFetch` of apps/web/src/shared/api (the Orval mutator, К9).
// - `pnpm dev:mock` (root) starts the web with MSW and passes extra arguments on to Vite (`--port`, `--strictPort`); the
//   browser worker is served at /mockServiceWorker.js only then.
// The probe registry is written under packages/shared (so `zod` resolves from that package) and the probe client under
// apps/web (so React Query and the wrapper resolve), in folders named .e2e-* that .gitignore already ignores.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sharedDir = join(root, 'packages/shared');
const webDir = join(root, 'apps/web');

// К3: the exact message of the criterion.
const STALE_MESSAGE = 'Договорът е променен: пусни pnpm contract:build';

// A made-up company id (UUID v7, ADR-002 §8) and a made-up key for the probe calls.
const COMPANY_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d';
const INTENT_KEY = '0193b7d2-4c1e-7a2b-9d3f-5e6a7b8c9d0e';

// The probe registry of К1 and К2. `withNote` changes one schema (К3: "сменя схема").
function probeRegistry({ withNote = false } = {}) {
  const note = withNote ? ", note: z.string()" : '';
  return `// INV-106 probe registry, written by e2e/contract-foundation.test.mjs and removed after it.
import { z } from 'zod';

const companyParams = z.object({ companyId: z.uuid() });
const sample = z.object({ id: z.uuid(), name: z.string(), amountCents: z.int()${note} });
const sampleInput = z.object({ name: z.string().min(1), amountCents: z.int() });

export const routes = [
  {
    name: 'listSamples', method: 'GET', path: '/companies/{companyId}/samples', module: 'companies',
    access: 'read', idempotencyKey: false, params: companyParams,
    response: z.object({ items: z.array(sample), nextCursor: z.string().nullable() }),
    errors: ['FORBIDDEN', 'NOT_FOUND'],
  },
  {
    name: 'createSample', method: 'POST', path: '/companies/{companyId}/samples', module: 'companies',
    access: 'write', idempotencyKey: true, params: companyParams, body: sampleInput, response: sample,
    errors: ['VALIDATION_FAILED', 'IDEMPOTENCY_KEY_REQUIRED', 'IDEMPOTENCY_KEY_REUSED', 'PERIOD_LOCKED', 'FORBIDDEN'],
  },
  {
    name: 'previewSample', method: 'POST', path: '/companies/{companyId}/samples/preview', module: 'companies',
    access: 'read', idempotencyKey: false, params: companyParams, body: sampleInput,
    response: z.object({ grossCents: z.int() }),
    errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
  },
];
`;
}

function pnpmRun(args, env = {}, timeout = 300_000) {
  const r = spawnSync('pnpm', args, {
    cwd: root,
    encoding: 'utf8',
    timeout,
    env: { ...process.env, ...env },
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: r.status, output: `${r.stdout ?? ''}\n${r.stderr ?? ''}${r.error ? `\n${r.error.message}` : ''}` };
}

function filesUnder(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else out.push(p);
  }
  return out;
}

// The file of the generated client that exports `name` (Orval: `export const name =` or `export function name(`).
function fileExporting(dir, name) {
  const re = new RegExp(`export\\s+(?:const|function|async\\s+function)\\s+${name}\\b`);
  return filesUnder(dir).find((f) => /\.tsx?$/.test(f) && re.test(readFileSync(f, 'utf8')));
}

// An OpenAPI parameter, with a $ref into components resolved.
function deref(doc, p) {
  if (p && typeof p.$ref === 'string') {
    const parts = p.$ref.replace(/^#\//, '').split('/');
    return parts.reduce((o, k) => (o === undefined ? undefined : o[k]), doc);
  }
  return p;
}

function headerParams(doc, path, method) {
  const item = doc.paths?.[path] ?? {};
  const op = item[method] ?? {};
  return [...(item.parameters ?? []), ...(op.parameters ?? [])]
    .map((p) => deref(doc, p))
    .filter((p) => p && p.in === 'header');
}

// Runs the generated key function `fn` of `file` with `args` in Vitest (which resolves the imports of the generated
// client) and returns what it returns; { error } with the output when the run fails. The probe files stay in `dir`.
function generatedQueryKey(dir, file, fn, args) {
  const out = join(dir, `${fn}.json`);
  const spec = `./${relative(dir, file).replace(/\\/g, '/').replace(/\.tsx?$/, '')}`;
  const testName = `${fn}.key.probe.test.ts`;
  writeFileSync(
    join(dir, testName),
    `import { writeFileSync } from 'node:fs';
import { test } from 'vitest';
import * as mod from '${spec}';

test('run ${fn}', () => {
  const f = (mod as Record<string, unknown>)[${JSON.stringify(fn)}];
  const key = typeof f === 'function' ? (f as (...a: unknown[]) => unknown)(...${JSON.stringify(args)}) : null;
  writeFileSync(${JSON.stringify(out)}, JSON.stringify(key));
});
`,
  );
  const config = join(dir, `${fn}.vitest.config.mjs`);
  writeFileSync(
    config,
    `export default { test: { root: ${JSON.stringify(dir)}, include: [${JSON.stringify(testName)}], environment: 'node' } };\n`,
  );
  const r = pnpmRun(['exec', 'vitest', 'run', '--config', config]);
  if (!existsSync(out)) return { error: `the key probe did not run:\n${r.output}` };
  return JSON.parse(readFileSync(out, 'utf8'));
}

// One probe: a registry under packages/shared and a client folder under apps/web, removed after the test.
function makeProbe() {
  const id = randomBytes(4).toString('hex');
  const registryDir = join(sharedDir, `.e2e-contract-${id}`);
  const webProbeDir = join(webDir, `.e2e-contract-${id}`);
  mkdirSync(registryDir, { recursive: true });
  mkdirSync(webProbeDir, { recursive: true });
  const registry = join(registryDir, 'registry.ts');
  const env = {
    CONTRACT_REGISTRY: registry,
    CONTRACT_OPENAPI: join(webProbeDir, 'openapi.json'),
    CONTRACT_CLIENT_DIR: join(webProbeDir, 'generated'),
  };
  return {
    registry,
    env,
    webProbeDir,
    clientDir: env.CONTRACT_CLIENT_DIR,
    remove() {
      rmSync(registryDir, { recursive: true, force: true });
      rmSync(webProbeDir, { recursive: true, force: true });
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// К1 and К2: one probe registry built once.

describe('К1 and К2: the probe registry through pnpm contract:build', () => {
  let probe;
  let build;
  let doc;

  before(() => {
    probe = makeProbe();
    writeFileSync(probe.registry, probeRegistry());
    build = pnpmRun(['contract:build'], probe.env);
    if (existsSync(probe.env.CONTRACT_OPENAPI)) doc = JSON.parse(readFileSync(probe.env.CONTRACT_OPENAPI, 'utf8'));
  });

  after(() => probe?.remove());

  test('К1: pnpm contract:build runs with the probe registry and writes openapi.json and generated/', () => {
    assert.equal(build.status, 0, `pnpm contract:build failed:\n${build.output}`);
    assert.ok(existsSync(probe.env.CONTRACT_OPENAPI), 'contract:build wrote no openapi.json at CONTRACT_OPENAPI');
    assert.ok(filesUnder(probe.clientDir).length > 0, 'contract:build wrote no client at CONTRACT_CLIENT_DIR');
  });

  test('К1: openapi.json has the path /api/v1/companies/{companyId}/samples with GET', () => {
    assert.ok(doc, `no openapi.json:\n${build.output}`);
    assert.match(String(doc.openapi), /^3\./, 'not an OpenAPI 3 document'); // ADR-001 §1: Orval reads OpenAPI
    const item = doc.paths?.['/api/v1/companies/{companyId}/samples']; // К1
    assert.ok(item, `paths: ${Object.keys(doc.paths ?? {}).join(', ')}`);
    assert.ok(item.get, 'the path has no GET');
  });

  test('К1: generated/ has a hook for the route whose query key starts with ["company", companyId]', () => {
    const file = fileExporting(probe.clientDir, 'useListSamples');
    assert.ok(file, 'no generated hook useListSamples for operationId listSamples');
    const code = readFileSync(file, 'utf8');
    // К1; ADR-001 §4: "Ключът на заявката ... започва с фирмата: ["company", companyId, ...]".
    // INV-188 К3: the key is set in orval.config.ts (override.query), so the generated text need not hold the literal
    // ['company', companyId; the generated key function is run instead and what it returns is checked.
    const key = generatedQueryKey(probe.webProbeDir, file, 'getListSamplesQueryKey', [COMPANY_ID]);
    assert.ok(Array.isArray(key), `getListSamplesQueryKey did not return a key: ${JSON.stringify(key)}`);
    assert.deepEqual(key.slice(0, 2), ['company', COMPANY_ID], `no query key starting with ["company", companyId]: ${JSON.stringify(key)}`);
    // К9: the generated functions go through the wrapper of shared/api (the Orval mutator).
    assert.match(code, /\bapiFetch\b/, 'the generated client does not call apiFetch of shared/api');
  });

  test('К2: Idempotency-Key is a required header in openapi.json where the route asks for it, and only there', () => {
    assert.ok(doc, `no openapi.json:\n${build.output}`);
    const create = headerParams(doc, '/api/v1/companies/{companyId}/samples', 'post');
    const key = create.find((p) => String(p.name).toLowerCase() === 'idempotency-key');
    assert.ok(key, 'POST .../samples has no Idempotency-Key header'); // К2
    assert.equal(key.required, true, 'Idempotency-Key is not required'); // К2
    // ADR-002 §8: "... не и на preview": a route without idempotencyKey has no required key.
    const preview = headerParams(doc, '/api/v1/companies/{companyId}/samples/preview', 'post');
    assert.ok(
      !preview.some((p) => String(p.name).toLowerCase() === 'idempotency-key' && p.required === true),
      'the preview route requires Idempotency-Key',
    );
  });

  test('К2: the generated function does not compile without Idempotency-Key, the one without the key does', () => {
    const createFile = fileExporting(probe.clientDir, 'createSample');
    const previewFile = fileExporting(probe.clientDir, 'previewSample');
    assert.ok(createFile, 'no generated function createSample');
    assert.ok(previewFile, 'no generated function previewSample');
    const spec = (f) => `./${relative(probe.webProbeDir, f).replace(/\\/g, '/').replace(/\.tsx?$/, '')}`;
    const body = "{ name: 'Ястребов ЕООД', amountCents: 116000 }";
    // The header is a required parameter that holds the key (Orval: `headers: { 'Idempotency-Key': string }`).
    writeFileSync(
      join(probe.webProbeDir, 'probe-ok.ts'),
      `import { createSample } from '${spec(createFile)}';
import { previewSample } from '${spec(previewFile)}';
type WithKey = Extract<Parameters<typeof createSample>[number], { 'Idempotency-Key': string }>;
export const hasKey: [WithKey] extends [never] ? 'missing' : 'present' = 'present';
export const key = '${INTENT_KEY}';
export function callPreview() {
  return previewSample('${COMPANY_ID}', ${body});
}
`,
    );
    writeFileSync(
      join(probe.webProbeDir, 'probe-missing.ts'),
      `import { createSample } from '${spec(createFile)}';
export function callWithoutKey() {
  return createSample('${COMPANY_ID}', ${body});
}
`,
    );
    writeFileSync(
      join(probe.webProbeDir, 'tsconfig.json'),
      JSON.stringify({ extends: '../tsconfig.json', compilerOptions: { noEmit: true }, include: ['./**/*.ts', '../src/vite-env.d.ts'] }),
    );
    const tsc = spawnSync('pnpm', ['exec', 'tsc', '-p', join(probe.webProbeDir, 'tsconfig.json')], {
      cwd: webDir,
      encoding: 'utf8',
      timeout: 180_000,
    });
    const out = `${tsc.stdout ?? ''}${tsc.stderr ?? ''}`;
    const errorsIn = (name) => out.split('\n').filter((l) => l.includes(name) && /error TS\d+/.test(l));
    assert.deepEqual(errorsIn('probe-ok.ts'), [], `the calls with the key, or without one where none is asked, do not compile:\n${out}`);
    assert.ok(errorsIn('probe-missing.ts').length > 0, `createSample compiles without Idempotency-Key (К2):\n${out}`);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К3: a schema changed without pnpm contract:build makes pnpm test fail with the message.

describe('К3: a changed contract without pnpm contract:build', () => {
  let probe;

  before(() => {
    probe = makeProbe();
  });

  after(() => probe?.remove());

  test('К3: contract:check passes right after contract:build and fails with the message after a schema change', () => {
    writeFileSync(probe.registry, probeRegistry());
    const build = pnpmRun(['contract:build'], probe.env);
    assert.equal(build.status, 0, `pnpm contract:build failed:\n${build.output}`);

    const fresh = pnpmRun(['contract:check'], probe.env);
    assert.equal(fresh.status, 0, `contract:check fails right after contract:build:\n${fresh.output}`);

    // К3: "сменя схема в packages/shared и не пусна pnpm contract:build".
    writeFileSync(probe.registry, probeRegistry({ withNote: true }));
    const stale = pnpmRun(['contract:check'], probe.env);
    assert.notEqual(stale.status, 0, 'contract:check passes with a changed schema');
    assert.ok(stale.output.includes(STALE_MESSAGE), `the output does not say "${STALE_MESSAGE}":\n${stale.output}`); // К3
  });

  test('К3: the committed openapi.json and generated client are current (this runs in pnpm test)', () => {
    // "Какво правим" т. 2 and т. 3: the committed outputs of the real registry.
    assert.ok(existsSync(join(sharedDir, 'openapi.json')), 'packages/shared/openapi.json is missing');
    assert.ok(existsSync(join(webDir, 'src/shared/api/generated')), 'apps/web/src/shared/api/generated/ is missing');
    const check = pnpmRun(['contract:check']);
    // On a stale contract `pnpm test` fails here, and the output carries the message of К3.
    assert.equal(check.status, 0, check.output.includes(STALE_MESSAGE) ? STALE_MESSAGE : `contract:check failed:\n${check.output}`);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К11: pnpm dev:mock answers from MSW; the production build has no MSW code.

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

async function waitForHttp(url, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {
      // not up yet
    }
    if (Date.now() > deadline) throw new Error(`${url} did not answer in ${timeoutMs} ms`);
    await sleep(500);
  }
}

function startDetached(args, cwd) {
  const child = spawn('pnpm', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: process.env });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  return {
    log: () => log,
    stop() {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        // already gone
      }
    },
  };
}

async function loadChromium() {
  const mod = await import('playwright');
  return mod.chromium ?? mod.default?.chromium;
}

const MSW_SIGNS = /mockServiceWorker|Mock Service Worker|\[MSW\]|msw\/browser/;

describe('К11: MSW only in pnpm dev:mock', () => {
  test('К11: the root package.json has the script dev:mock', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    assert.equal(typeof pkg.scripts?.['dev:mock'], 'string', 'root script "dev:mock" is missing'); // К11
  });

  test('К11: pnpm --filter @invoicely/web build leaves no MSW code in the output', () => {
    // Built into a temp folder, so it never races the other e2e files that build apps/web/dist.
    const outDir = mkdtempSync(join(tmpdir(), 'invoicely-inv106-web-'));
    try {
      execFileSync('pnpm', ['--filter', '@invoicely/web', 'build', '--outDir', outDir, '--emptyOutDir'], {
        cwd: root,
        encoding: 'utf8',
        timeout: 300_000,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const files = filesUnder(outDir);
      assert.ok(files.length > 0, 'the build wrote nothing');
      const worker = files.filter((f) => /mockServiceWorker/.test(f));
      assert.deepEqual(worker, [], 'the build has the MSW worker file'); // К11
      const withMsw = files.filter((f) => /\.(m?js|html)$/.test(f) && MSW_SIGNS.test(readFileSync(f, 'utf8')));
      assert.deepEqual(withMsw.map((f) => relative(outDir, f)), [], 'MSW code in the build'); // К11
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  describe('К11: pnpm dev:mock and plain dev', () => {
    let mockPort;
    let devPort;
    let mockServer;
    let devServer;
    let browser;

    before(async () => {
      mockPort = await freePort();
      devPort = await freePort();
      mockServer = startDetached(['dev:mock', '--port', String(mockPort), '--strictPort'], root);
      devServer = startDetached(['--filter', '@invoicely/web', 'dev', '--port', String(devPort), '--strictPort'], root);
      await waitForHttp(`http://localhost:${mockPort}/`).catch((e) => {
        throw new Error(`${e.message}\n${mockServer.log()}`);
      });
      await waitForHttp(`http://localhost:${devPort}/`).catch((e) => {
        throw new Error(`${e.message}\n${devServer.log()}`);
      });
    });

    after(async () => {
      await browser?.close();
      mockServer?.stop();
      devServer?.stop();
    });

    test('К11: pnpm dev:mock serves the MSW worker and plain dev does not', async () => {
      const mock = await fetch(`http://localhost:${mockPort}/mockServiceWorker.js`);
      assert.equal(mock.status, 200, 'dev:mock does not serve /mockServiceWorker.js');
      assert.match(await mock.text(), /Mock Service Worker/, 'dev:mock does not serve the MSW worker');
      const plain = await fetch(`http://localhost:${devPort}/mockServiceWorker.js`);
      assert.doesNotMatch(await plain.text(), /Mock Service Worker/, 'plain dev serves the MSW worker');
    });

    test('К11: in pnpm dev:mock the page is controlled by the MSW worker, in plain dev by none', async () => {
      const chromium = await loadChromium();
      browser = await chromium.launch();
      const page = await browser.newPage();
      await page.goto(`http://localhost:${mockPort}/`);
      // The page runs in the browser, where navigator exists.
      await page.waitForFunction(
        () => globalThis.navigator.serviceWorker?.controller?.scriptURL.endsWith('/mockServiceWorker.js') === true,
        undefined,
        { timeout: 30_000 },
      );
      const plain = await browser.newPage();
      await plain.goto(`http://localhost:${devPort}/`);
      await sleep(3_000);
      const controller = await plain.evaluate(() => globalThis.navigator.serviceWorker?.controller?.scriptURL ?? null);
      assert.equal(controller, null, 'plain dev runs a service worker');
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К12: the screens and routes of M1 are not touched.

function gitOut(args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

// Извън обхвата: "Преместване на екраните и маршрутите от M1 ... тук те работят както са."
const M1_PATHS = [
  'apps/web/src/screens',
  'apps/web/src/routes',
  'apps/web/src/features',
  'apps/api/src/modules/workspaces',
  'apps/api/src/common/auth',
  'apps/api/src/common/health',
];

test('К12: the M1 screens, web routes and api routes are unchanged against main', (t) => {
  const base = ['origin/main', 'main'].map((ref) => gitOut(['merge-base', 'HEAD', ref])).find((b) => b);
  if (!base) {
    t.skip('no main branch in this checkout to compare with');
    return;
  }
  const changed = gitOut(['diff', '--name-only', base, '--', ...M1_PATHS]);
  assert.equal(changed, '', `M1 files changed: ${changed}`); // К12
});

test('К12: pnpm test still runs the whole vitest suite and every E2E scenario of e2e/', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const script = String(pkg.scripts?.test ?? '');
  assert.match(script, /\bvitest run\b/, 'pnpm test no longer runs vitest'); // К12
  assert.match(script, /node --test "?e2e\/\*\*\/\*\.test\.mjs"?/, 'pnpm test no longer runs every e2e/ file'); // К12
});

// ---------------------------------------------------------------------------------------------------------------
// К13: the README section "Договор".

test('К13: README has a section "Договор" with the registry, adding a route, the commands and the rule', () => {
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  const start = readme.search(/^#{2,3} Договор\s*$/m);
  assert.notEqual(start, -1, 'README has no heading "Договор"'); // К13
  const rest = readme.slice(start);
  // The section ends at the next heading of level 1 or 2 after its own heading line.
  const firstLine = rest.indexOf('\n') + 1;
  const next = firstLine === 0 ? -1 : rest.slice(firstLine).search(/^#{1,2} /m);
  const section = next === -1 ? rest : rest.slice(0, firstLine + next);
  assert.match(section, /packages\/shared\/src\/api/, 'the section does not say where the registry is'); // К13
  assert.match(section, /маршрут/i, 'the section does not say how to add a route'); // К13
  assert.match(section, /pnpm contract:build/, 'the section does not name pnpm contract:build'); // К13
  assert.match(section, /pnpm dev:mock/, 'the section does not name pnpm dev:mock'); // К13
  // К13: "правилото, че packages/shared се сменя само в задачи „Договор“".
  assert.match(section, /packages\/shared[^\n]*само[^\n]*Договор/, 'the section does not give the rule for packages/shared');
});
