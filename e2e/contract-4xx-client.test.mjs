// INV-197 К2: the Orval client of web describes the answer OpenAPI gives under the range key "4XX" (the review warning
// on packages/shared/scripts/openapi.ts:82 of PR #27: "засега packages/shared/openapi.json е с "paths": {}. Затова нито
// contract:check, нито Orval са го видели на истински маршрут. Ако Orval не генерира тип за диапазон, клиентът на web
// няма да описва този отговор"; Fix: "проверете, че генерираният клиент на Orval описва отговора от „4XX“"; ADR-001 §1
// and §4: Orval generates the client from OpenAPI).
//
// Decision: the fix waits for "the first Договор task with routes"; the registry has none yet, so the check is made now
// on a probe registry with real-looking routes (a GET and a POST, as the first such task will add) through the same
// `pnpm contract:build` and apps/web/orval.config.ts. A test is the check that stays: it runs on every PR, also once the
// real routes come.
//
// How "describes" is told apart: every route also has its own error answers (401, 403, 500, 503, ...) with the same
// ApiError schema, so the error type of a full route says nothing about "4XX". The test keeps the OpenAPI that
// contract:build wrote, removes every error answer except "4XX" and runs Orval with the configuration of apps/web on it:
// the error type of each hook must then still name ApiError (`ErrorType<ApiError>`), which only the "4XX" answer can give.
// A control run without "4XX" shows that the assertion tells the two apart.
//
// Contract this test assumes (as in e2e/contract-query-keys.test.mjs of INV-188; say so in the PR if it differs, and the
// test author decides):
// - `pnpm contract:build` takes CONTRACT_REGISTRY, CONTRACT_OPENAPI and CONTRACT_CLIENT_DIR;
// - apps/web/orval.config.ts reads ORVAL_INPUT and ORVAL_OUTPUT;
// - the error type of a generated hook is `export type <Name>QueryError = ErrorType<...>` (GET) or
//   `export type <Name>MutationError = ErrorType<...>` (POST), Orval's own naming, with ErrorType of
//   apps/web/src/shared/api/api-fetch.ts.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sharedDir = join(root, 'packages/shared');
const webDir = join(root, 'apps/web');

// Made-up routes of invoicing: neither lists REQUEST_REJECTED in `errors` (it comes on every route, INV-193 К2).
const PROBE_REGISTRY = `// INV-197 probe registry, written by e2e/contract-4xx-client.test.mjs and removed after it.
import { z } from 'zod';

const companyParams = z.object({ companyId: z.uuid() });

export const routes = [
  {
    name: 'listInvoices', method: 'GET', path: '/companies/{companyId}/invoices', module: 'invoicing',
    access: 'read', idempotencyKey: false, params: companyParams,
    response: z.object({ items: z.array(z.object({ id: z.uuid(), number: z.string(), totalCents: z.int() })), nextCursor: z.string().nullable() }),
    errors: ['FORBIDDEN'],
  },
  {
    name: 'issueInvoice', method: 'POST', path: '/companies/{companyId}/invoices', module: 'invoicing',
    access: 'write', idempotencyKey: true, params: companyParams,
    body: z.object({ number: z.string().regex(/^\\d{10}$/), counterpartyEik: z.string().regex(/^\\d{9}$/) }),
    response: z.object({ id: z.uuid(), number: z.string() }),
    errors: ['VALIDATION_FAILED', 'IDEMPOTENCY_KEY_REQUIRED', 'PERIOD_LOCKED', 'FORBIDDEN'],
  },
];
`;

// The error types of the two hooks, by Orval's naming.
const ERROR_TYPES = ['ListInvoicesQueryError', 'IssueInvoiceMutationError'];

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

function allText(dir) {
  if (!existsSync(dir)) return '';
  return readdirSync(dir)
    .map((name) => join(dir, name))
    .map((p) => (statSync(p).isDirectory() ? allText(p) : p.endsWith('.ts') ? readFileSync(p, 'utf8') : ''))
    .join('\n');
}

// `export type <name> = <type>` in the generated client, or null.
function typeOf(client, name) {
  const m = client.match(new RegExp(`export type ${name} = ([^\\n;]+)`));
  return m ? m[1].trim() : null;
}

// Writes `doc` with only the 2xx answers and the error answers in `keep`, runs Orval with apps/web/orval.config.ts alone
// on it and returns the generated client's text.
function orvalWith(probeDir, doc, keep, folder) {
  const copy = JSON.parse(JSON.stringify(doc));
  for (const ops of Object.values(copy.paths ?? {})) {
    for (const op of Object.values(ops)) {
      for (const key of Object.keys(op.responses ?? {})) {
        if (!key.startsWith('2') && !keep.includes(key)) delete op.responses[key];
      }
    }
  }
  const input = join(probeDir, `${folder}.json`);
  writeFileSync(input, JSON.stringify(copy, null, 2));
  const r = run(join(webDir, 'node_modules/.bin/orval'), ['--config', join(webDir, 'orval.config.ts')], {
    cwd: webDir,
    env: { ORVAL_INPUT: input, ORVAL_OUTPUT: join(probeDir, folder) },
  });
  assert.equal(r.status, 0, `orval failed:\n${r.output}`);
  return allText(join(probeDir, folder));
}

describe('К2: the Orval client of web describes the "4XX" answer', () => {
  const id = randomBytes(4).toString('hex');
  const registryDir = join(sharedDir, `.e2e-4xx-${id}`);
  const probeDir = join(webDir, `.e2e-4xx-${id}`);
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

  function builtDoc() {
    assert.equal(build.status, 0, `pnpm contract:build failed:\n${build.output}`);
    return JSON.parse(readFileSync(env.CONTRACT_OPENAPI, 'utf8'));
  }

  test('К2: contract:build puts "4XX" with the ApiError schema on real routes', () => {
    const doc = builtDoc();
    for (const [path, method] of [
      ['/api/v1/companies/{companyId}/invoices', 'get'],
      ['/api/v1/companies/{companyId}/invoices', 'post'],
    ]) {
      const range = doc.paths?.[path]?.[method]?.responses?.['4XX'];
      // К2: "ключът „4XX“ е по OpenAPI 3.1"; INV-193 К2: REQUEST_REJECTED in the error format of ADR-002 §8.
      assert.ok(range, `${method} ${path}: no "4XX" answer`);
      assert.deepEqual(range.content?.['application/json']?.schema, { $ref: '#/components/schemas/ApiError' });
    }
  });

  test('К2: with "4XX" as the only error answer, the generated error type of each hook is ErrorType<ApiError>', () => {
    const client = orvalWith(probeDir, builtDoc(), ['4XX'], 'only-4xx');
    for (const name of ERROR_TYPES) {
      // К2: "проверете, че генерираният клиент на Orval описва отговора от „4XX“".
      assert.equal(typeOf(client, name), 'ErrorType<ApiError>', `${name} in the client generated from "4XX" alone`);
    }
  });

  test('К2 control: without "4XX" and the other error answers the error type does not name ApiError', () => {
    // Shows that the assertion above is caused by "4XX": with no error answer Orval has no body type to name.
    const client = orvalWith(probeDir, builtDoc(), [], 'no-errors');
    for (const name of ERROR_TYPES) {
      const type = typeOf(client, name);
      assert.ok(type, `${name} is missing from the generated client`);
      assert.notEqual(type, 'ErrorType<ApiError>', `${name} names ApiError without any error answer`);
    }
  });

  test('К2: the client of pnpm contract:build for real routes keeps ErrorType<ApiError> on each hook', () => {
    assert.equal(build.status, 0, `pnpm contract:build failed:\n${build.output}`);
    const client = allText(env.CONTRACT_CLIENT_DIR);
    for (const name of ERROR_TYPES) {
      assert.equal(typeOf(client, name), 'ErrorType<ApiError>', `${name} in the client of contract:build`); // К2
    }
  });
});
