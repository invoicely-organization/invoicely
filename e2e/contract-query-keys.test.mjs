// INV-188 К3: the query key ["company", companyId, ...] of every generated hook of a route under /companies/{companyId}
// comes from the configuration of Orval (apps/web/orval.config.ts, `override.query`), not from a regular expression run
// over the generated code afterwards (the review warning on packages/shared/scripts/contract.ts:83 of PR #21; ADR-001 §4:
// "Ключовете се задават в конфигурацията на Orval"; "тест, който минава през всички генерирани ключове").
//
// Decision: the fix of К3 has two ways ("ключът да се задава в override.query ...; ако това не може, contract:build да
// пада ..."). Orval 8.51 (the version in apps/web) has `override.query.queryKey` (a mutator for the key:
// node_modules/@orval/core/dist/index.d.mts, `queryKey?: Mutator`), so the first way is possible and is what this tests.
//
// Contract this test assumes (as in INV-106 e2e/contract-foundation.test.mjs; say so in the PR if it differs, and the
// test author decides):
// - `pnpm contract:build` takes CONTRACT_REGISTRY, CONTRACT_OPENAPI and CONTRACT_CLIENT_DIR and writes the probe
//   registry's openapi.json and client there.
// - apps/web/orval.config.ts reads ORVAL_INPUT (the openapi.json) and ORVAL_OUTPUT (the client folder).
// - Orval exports for a GET route named `listSamples` the key function `getListSamplesQueryKey(<path params in order>,
//   <query params>?)` (Orval's own naming, kept by the configuration).
// The keys are not read from the text of the generated code: the generated functions are run (in Vitest, which
// resolves the imports of the generated client) and their return values are compared.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sharedDir = join(root, 'packages/shared');
const webDir = join(root, 'apps/web');

// Made-up ids (UUID v7, ADR-002 §8) and a VAT period.
const COMPANY_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d';
const SAMPLE_ID = '0193c1d8-2b3a-7c4d-8e5f-6a7b8c9d0e1f';
const PERIOD = '2026-10';

// Every GET route under /companies/{companyId}: the company itself, a list with a query, one item with a second path
// parameter, and a nested route with a parameter that is not an id. The review: "Ако ... параметърът не се казва точно
// companyId, заместването тихо не прави нищо": the routes have other parameters next to companyId.
const PROBE_REGISTRY = `// INV-188 probe registry, written by e2e/contract-query-keys.test.mjs and removed after it.
import { z } from 'zod';

const companyParams = z.object({ companyId: z.uuid() });
const sample = z.object({ id: z.uuid(), name: z.string(), amountCents: z.int() });

export const routes = [
  {
    name: 'getCompany', method: 'GET', path: '/companies/{companyId}', module: 'companies',
    access: 'read', idempotencyKey: false, params: companyParams,
    response: z.object({ id: z.uuid(), name: z.string(), eik: z.string() }),
    errors: ['FORBIDDEN', 'NOT_FOUND'],
  },
  {
    name: 'listSamples', method: 'GET', path: '/companies/{companyId}/samples', module: 'companies',
    access: 'read', idempotencyKey: false, params: companyParams, query: z.object({ period: z.string().optional() }),
    response: z.object({ items: z.array(sample), nextCursor: z.string().nullable() }),
    errors: ['FORBIDDEN', 'NOT_FOUND'],
  },
  {
    name: 'getSample', method: 'GET', path: '/companies/{companyId}/samples/{sampleId}', module: 'companies',
    access: 'read', idempotencyKey: false, params: z.object({ companyId: z.uuid(), sampleId: z.uuid() }),
    response: sample,
    errors: ['FORBIDDEN', 'NOT_FOUND'],
  },
  {
    name: 'getVatReturn', method: 'GET', path: '/companies/{companyId}/periods/{period}/vat-return', module: 'vat',
    access: 'read', idempotencyKey: false, params: z.object({ companyId: z.uuid(), period: z.string() }),
    response: z.object({ period: z.string(), cell50Cents: z.int() }),
    errors: ['FORBIDDEN', 'NOT_FOUND'],
  },
];
`;

// The arguments each key function is called with: the path parameters in order, then the query.
const CALLS = {
  getCompany: [COMPANY_ID],
  listSamples: [COMPANY_ID, { period: PERIOD }],
  getSample: [COMPANY_ID, SAMPLE_ID],
  getVatReturn: [COMPANY_ID, PERIOD],
};

// A Vitest file that imports every generated module of `folder`, runs every exported get...QueryKey and writes what each
// returns into keys.json (null when the function is missing).
function keyProbe(folder) {
  return `import { writeFileSync } from 'node:fs';
import { test } from 'vitest';

const modules: Record<string, Record<string, unknown>> = import.meta.glob('./${folder}/**/*.ts', { eager: true });
const calls: Record<string, unknown[]> = ${JSON.stringify(CALLS)};

test('collect the generated query keys', () => {
  const keys: Record<string, unknown> = {};
  const all: string[] = [];
  for (const mod of Object.values(modules)) {
    for (const [name, value] of Object.entries(mod)) {
      if (/^get\\w+QueryKey$/.test(name) && typeof value === 'function') all.push(name);
    }
  }
  for (const [route, args] of Object.entries(calls)) {
    const fn = 'get' + route[0].toUpperCase() + route.slice(1) + 'QueryKey';
    const mod = Object.values(modules).find((m) => typeof m[fn] === 'function');
    keys[route] = mod ? (mod[fn] as (...a: unknown[]) => unknown)(...args) : null;
  }
  writeFileSync(${JSON.stringify('__OUT__')}, JSON.stringify({ keys, all }));
});
`;
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    cwd: root,
    encoding: 'utf8',
    timeout: 300_000,
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
    env: { ...process.env, ...(opts.env ?? {}) },
  });
  return { status: r.status, output: `${r.stdout ?? ''}\n${r.stderr ?? ''}${r.error ? `\n${r.error.message}` : ''}` };
}

// Runs keyProbe over `folder` (under probeDir) and returns { keys, all }, or the output of the failed run.
function collectKeys(probeDir, folder) {
  const out = join(probeDir, `${folder}-keys.json`);
  const testFile = join(probeDir, `${folder}.keys.probe.test.ts`);
  writeFileSync(testFile, keyProbe(folder).replace(JSON.stringify('__OUT__'), JSON.stringify(out)));
  const config = join(probeDir, `${folder}.vitest.config.mjs`);
  writeFileSync(
    config,
    `export default { test: { root: ${JSON.stringify(probeDir)}, include: [${JSON.stringify(`${folder}.keys.probe.test.ts`)}], environment: 'node', passWithNoTests: false } };\n`,
  );
  const r = run('pnpm', ['exec', 'vitest', 'run', '--config', config]);
  if (!existsSync(out)) return { error: `the key probe did not run:\n${r.output}` };
  return JSON.parse(readFileSync(out, 'utf8'));
}

function assertCompanyKeys(result, how) {
  assert.ok(!result.error, result.error);
  const { keys, all } = result;
  const expected = Object.keys(CALLS).map((r) => `get${r[0].toUpperCase()}${r.slice(1)}QueryKey`).sort();
  // ADR-001 §4: "тест, който минава през всички генерирани ключове": every generated key function is one of the probe
  // routes, and every probe route has one.
  assert.deepEqual([...new Set(all)].sort(), expected, `${how}: the generated key functions`);
  for (const [route, key] of Object.entries(keys)) {
    assert.ok(Array.isArray(key), `${how}: ${route} key is not an array: ${JSON.stringify(key)}`);
    // К3; ADR-001 §4: "Ключът на заявката ... започва с фирмата: ["company", companyId, ...]".
    assert.deepEqual(key.slice(0, 2), ['company', COMPANY_ID], `${how}: ${route} key ${JSON.stringify(key)}`);
  }
  // One key for one query: other path parameters stay in the key, so two items do not share a cache entry.
  assert.ok(JSON.stringify(keys.getSample).includes(SAMPLE_ID), `${how}: getSample key ${JSON.stringify(keys.getSample)}`);
  assert.ok(JSON.stringify(keys.getVatReturn).includes(PERIOD), `${how}: getVatReturn key ${JSON.stringify(keys.getVatReturn)}`);
  const texts = Object.values(keys).map((k) => JSON.stringify(k));
  assert.equal(new Set(texts).size, texts.length, `${how}: two routes share a key: ${texts.join(' ')}`);
}

describe('К3: the query keys of the routes under /companies/{companyId}', () => {
  const id = randomBytes(4).toString('hex');
  const registryDir = join(sharedDir, `.e2e-keys-${id}`);
  const probeDir = join(webDir, `.e2e-keys-${id}`);
  const env = {
    CONTRACT_REGISTRY: join(registryDir, 'registry.ts'),
    CONTRACT_OPENAPI: join(probeDir, 'openapi.json'),
    CONTRACT_CLIENT_DIR: join(probeDir, 'generated'),
  };
  let build;

  before(() => {
    mkdirSync(registryDir, { recursive: true });
    mkdirSync(probeDir, { recursive: true });
    writeFileSync(env.CONTRACT_REGISTRY, PROBE_REGISTRY);
    build = run('pnpm', ['contract:build'], { env });
  });

  after(() => {
    rmSync(registryDir, { recursive: true, force: true });
    rmSync(probeDir, { recursive: true, force: true });
  });

  test('К3: every generated key of pnpm contract:build starts with ["company", companyId]', () => {
    assert.equal(build.status, 0, `pnpm contract:build failed:\n${build.output}`);
    assertCompanyKeys(collectKeys(probeDir, 'generated'), 'contract:build');
  });

  test('К3: apps/web/orval.config.ts alone, without contract.ts, gives keys that start with ["company", companyId]', () => {
    // К3: "Ключът ... не идва от конфигурацията на Orval, а от регулярен израз върху генерирания код": Orval run with the
    // configuration of apps/web only (no step of contract.ts after it) must already give the key.
    assert.ok(existsSync(env.CONTRACT_OPENAPI), `contract:build wrote no openapi.json:\n${build.output}`);
    const orval = run(join(webDir, 'node_modules/.bin/orval'), ['--config', join(webDir, 'orval.config.ts')], {
      cwd: webDir,
      env: { ORVAL_INPUT: env.CONTRACT_OPENAPI, ORVAL_OUTPUT: join(probeDir, 'orval-only') },
    });
    assert.equal(orval.status, 0, `orval failed:\n${orval.output}`);
    assertCompanyKeys(collectKeys(probeDir, 'orval-only'), 'orval.config.ts alone');
  });
});
