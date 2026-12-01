// INV-135 "Памет по доставчик: договор": the registry, the CompanyMemory schema and the error code in packages/shared.
// К1 (the two routes in the registry and in openapi.json, a second build changes nothing), К4 (the CompanyMemory
// schema), the error MEMORY_NOT_FOUND, К10 (the paths the branch changes). The mocks (К2, К5–К9) and the generated
// client (К3) are tested in apps/web/src/shared/api/mocks/company-memory.test.ts.
//
// Contract this test assumes (the task names the routes, the fields and the texts, not every shape; say so in the PR
// if it differs, and the test author decides):
// - The two routes are records of `routes` (INV-106 registry), found by method and path without /api/v1; the name of
//   the path parameter of the memory is free ({id} or {memoryId}):
//     GET    /companies/{companyId}/company-memory        query = { q?, cursor?, limit? }, response = { items, nextCursor }
//     DELETE /companies/{companyId}/company-memory/{id}   204, no body
// - Both belong to the module `documents` (ADR-011: documents owns `company_memory`; ADR-002 §9 "Документи ... /company-memory").
// - The CompanyMemory schema is the item of the list answer (`items[]`); it is tested through the response schema of
//   the GET route, so its export name is free.
// - `limit` is checked as the query arrives from the URL (text) or as a number; either form may be the one the schema
//   takes, but 101 is refused in both.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import { buildOpenApi } from '../../scripts/openapi.ts';
import { ERROR_CODES, ERROR_STATUS } from './errors.ts';
import { type ApiRoute, fullPath, successStatus } from './route.ts';
import { routes } from './routes.ts';

// ---------------------------------------------------------------------------------------------------------------
// The routes of the table "Маршрут | Заявка | Отговор".

const MEMORY = String.raw`/companies/\{companyId\}/company-memory`;
const ROUTES = {
  list: { method: 'GET', path: new RegExp(`^${MEMORY}$`) },
  forget: { method: 'DELETE', path: new RegExp(`^${MEMORY}/\\{\\w+\\}$`) },
} as const;
type RouteKey = keyof typeof ROUTES;

function route(key: RouteKey): ApiRoute {
  const { method, path } = ROUTES[key];
  const found = routes.filter((r) => r.method === method && path.test(r.path));
  if (found.length !== 1) {
    throw new Error(
      `expected one ${method} ${String(path)} in the registry, found ${found.length}; routes: ${routes
        .map((r) => `${r.method} ${r.path}`)
        .join(', ')}`,
    );
  }
  const [r] = found;
  if (r === undefined) throw new Error('unreachable');
  return r;
}

function queryOf(key: RouteKey): z.ZodType {
  const query = route(key).query;
  if (query === undefined) throw new Error(`${key} has no query schema`);
  return query;
}

function passes(schema: z.ZodType, value: unknown): boolean {
  const r = schema.safeParse(value);
  if (!r.success) console.log(JSON.stringify(r.error.issues.map((i) => ({ path: i.path, message: i.message }))));
  return r.success;
}

// ---------------------------------------------------------------------------------------------------------------
// The example of К4: "Телеком Тест ЕАД", category "8 Телефон и интернет", confirmed by "Мария Тестова". Made-up ids
// (UUID v7, ADR-002 §8); the other values are the "Пример" column of the table of the fields.

const MEMORY_ID = '0193f1a2-3b4c-7d5e-8f6a-7b8c9d0e1f01';
const COUNTERPARTY_ID = '0193f1a2-3b4c-7d5e-8f6a-7b8c9d0e1f02';
const CATEGORY_ID = '0193f1a2-3b4c-7d5e-8f6a-7b8c9d0e1f03';
const USER_ID = '0193f1a2-3b4c-7d5e-8f6a-7b8c9d0e1f04';
const SOURCE_DOCUMENT_ID = '0193f1a2-3b4c-7d5e-8f6a-7b8c9d0e1f05';

const TELEKOM_MEMORY = {
  id: MEMORY_ID,
  counterparty: {
    id: COUNTERPARTY_ID,
    name: 'Телеком Тест ЕАД', // "counterparty | Пример"; К4
    eik: '999000214', // "counterparty | Пример"
    vatNumber: 'BG999000214', // "counterparty | Пример"
  },
  category: { id: CATEGORY_ID, code: '8', title: 'Телефон и интернет' }, // "category | Пример": 8, Телефон и интернет; К4
  confirmedBy: { id: USER_ID, name: 'Мария Тестова' }, // "confirmedBy | Пример"; К4
  confirmedAt: '2026-12-01T09:15:00Z', // "confirmedAt | Пример"
  sourceDocumentId: SOURCE_DOCUMENT_ID, // "sourceDocumentId | да"
};

// A CompanyMemory checked through the answer of the list (items[] is CompanyMemory).
const listOfOne = (item: unknown) => ({ items: [item], nextCursor: null });
const memoryPasses = (item: unknown) => passes(route('list').response, listOfOne(item));
const memoryFails = (item: unknown) => !route('list').response.safeParse(listOfOne(item)).success;

function without<T extends Record<string, unknown>>(value: T, key: keyof T): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...value };
  delete copy[key as string];
  return copy;
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

// ---------------------------------------------------------------------------------------------------------------
// К1

describe('К1: the two routes in the registry and in openapi.json', () => {
  test('К1: the registry has GET /company-memory and DELETE /company-memory/{id} once each', () => {
    for (const key of Object.keys(ROUTES) as RouteKey[]) expect(route(key).method).toBe(ROUTES[key].method); // К1
  });

  test('К1: both routes belong to the module documents', () => {
    // ADR-011: documents owns company_memory; ADR-002 §9: /company-memory is in the row "Документи".
    for (const key of Object.keys(ROUTES) as RouteKey[]) expect(route(key).module, key).toBe('documents');
  });

  test('К1: GET reads, DELETE writes; neither asks for Idempotency-Key', () => {
    expect(route('list').access).toBe('read');
    expect(route('forget').access).toBe('write'); // "паметта спира да важи от днес"
    // ADR-002 §8: the key is for a POST that creates or starts an action; DELETE is safe to repeat (Agent notes: "204 и
    // при повторение, за да е безопасен двойният клик").
    for (const key of Object.keys(ROUTES) as RouteKey[]) expect(route(key).idempotencyKey, key).toBe(false);
  });

  test('К1: GET answers 200 and DELETE answers 204', () => {
    expect(successStatus(route('list'))).toBe(200); // "200 { items: CompanyMemory[], nextCursor }"
    expect(successStatus(route('forget'))).toBe(204); // "204; паметта спира да важи от днес"
  });

  test('К1: DELETE answers 204 with no body by its response schema', () => {
    expect(route('forget').response.safeParse(undefined).success).toBe(true); // "204" has no body
  });

  const openapi = () =>
    JSON.parse(readFileSync(join(repoRoot, 'packages/shared/openapi.json'), 'utf8')) as {
      paths?: Record<string, Record<string, unknown>>;
    };

  test('К1: openapi.json has the two routes under /api/v1/companies/{companyId}', () => {
    const paths = openapi().paths ?? {};
    for (const key of Object.keys(ROUTES) as RouteKey[]) {
      const r = route(key);
      expect(fullPath(r).startsWith('/api/v1/companies/{companyId}/company-memory'), fullPath(r)).toBe(true); // "под /api/v1/companies/{companyId}"
      expect(paths[fullPath(r)]?.[r.method.toLowerCase()], `openapi.json has no ${r.method} ${fullPath(r)}`).toBeDefined(); // К1
    }
  });

  test('К1: openapi.json is the build of the registry, and a second build gives the same', () => {
    const first = JSON.parse(JSON.stringify(buildOpenApi(routes))) as unknown;
    const second = JSON.parse(JSON.stringify(buildOpenApi(routes))) as unknown;
    expect(second).toEqual(first); // К1 "втори прогон не променя нищо"
    expect(openapi()).toEqual(first); // К1 "със схемите от регистъра"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The request of GET /company-memory: q, cursor, limit (до 100).

describe('Маршрути: the query of GET /company-memory', () => {
  test('q, cursor and limit 100 pass; no query passes', () => {
    expect(passes(queryOf('list'), {})).toBe(true);
    expect(passes(queryOf('list'), { q: 'телеком' })).toBe(true); // К6 "q=телеком"
    expect(passes(queryOf('list'), { q: '999000214' })).toBe(true); // "q (част от името или ЕИК)"
    expect(passes(queryOf('list'), { cursor: 'c2' })).toBe(true); // "cursor"
    const q = queryOf('list');
    expect(q.safeParse({ limit: '100' }).success || q.safeParse({ limit: 100 }).success).toBe(true); // "limit (до 100)"
  });

  test('limit 101 does not pass', () => {
    const q = queryOf('list');
    expect(q.safeParse({ limit: '101' }).success).toBe(false); // "limit (до 100)"
    expect(q.safeParse({ limit: 101 }).success).toBe(false);
  });

  test('the answer is { items, nextCursor }', () => {
    expect(passes(route('list').response, { items: [], nextCursor: null })).toBe(true); // К5 "подменен отговор без редове"
    expect(passes(route('list').response, { items: [TELEKOM_MEMORY], nextCursor: 'c2' })).toBe(true);
    expect(route('list').response.safeParse({ items: [TELEKOM_MEMORY] }).success).toBe(false); // "{ items, nextCursor }"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К4

describe('К4: the CompanyMemory schema', () => {
  test('К4: the example of "Телеком Тест ЕАД", "8 Телефон и интернет", confirmed by "Мария Тестова" passes', () => {
    expect(memoryPasses(TELEKOM_MEMORY)).toBe(true); // К4 "тогава минава"
  });

  test('К4: without category it does not pass', () => {
    expect(memoryFails(without(TELEKOM_MEMORY, 'category'))).toBe(true); // К4 "Без category ... не минава"
  });

  test('К4: without counterparty.name it does not pass', () => {
    const counterparty = without(TELEKOM_MEMORY.counterparty, 'name');
    expect(memoryFails({ ...TELEKOM_MEMORY, counterparty })).toBe(true); // К4 "без counterparty.name не минава"
  });

  test('К4 (the fields): a counterparty without EIK and with a foreign VAT number passes', () => {
    // "eik и vatNumber могат да са null"; К5 "Software Test GmbH ... (без ЕИК, с DE999000111)".
    const counterparty = { id: COUNTERPARTY_ID, name: 'Software Test GmbH', eik: null, vatNumber: 'DE999000111' };
    expect(memoryPasses({ ...TELEKOM_MEMORY, counterparty })).toBe(true);
  });

  test('К4 (the fields): a counterparty without EIK and VAT number passes', () => {
    const counterparty = { ...TELEKOM_MEMORY.counterparty, eik: null, vatNumber: null }; // "могат да са null"
    expect(memoryPasses({ ...TELEKOM_MEMORY, counterparty })).toBe(true);
  });

  test.each([
    ['id', 'id'], // "id | да"
    ['counterparty', 'counterparty'], // "counterparty | да"
    ['confirmedBy', 'confirmedBy'], // "confirmedBy | да"
    ['confirmedAt', 'confirmedAt'], // "confirmedAt | да"
    ['sourceDocumentId', 'sourceDocumentId'], // "sourceDocumentId | да"
  ] as const)('К4 (the fields): without %s it does not pass', (_label, key) => {
    expect(memoryFails(without(TELEKOM_MEMORY, key))).toBe(true);
  });

  test.each([
    ['id that is not a UUID', { id: 'memory-1' }], // "id | UUID"
    ['sourceDocumentId that is not a UUID', { sourceDocumentId: 'doc-1' }], // "документът" is an id (ADR-002 §8)
    ['category without code', { category: { id: CATEGORY_ID, title: 'Телефон и интернет' } }], // "{ id, code, title }"
    ['category without title', { category: { id: CATEGORY_ID, code: '8' } }], // "{ id, code, title }"
    ['confirmedBy without name', { confirmedBy: { id: USER_ID } }], // "{ id, name }"
    ['counterparty without id', { counterparty: without(TELEKOM_MEMORY.counterparty, 'id') }], // "{ id, name, eik, vatNumber }"
    ['confirmedAt without a time zone', { confirmedAt: '2026-12-01T09:15:00' }], // "момент"; ADR-002 §8 "ISO с часова зона"
    ['confirmedAt as a date', { confirmedAt: '2026-12-01' }], // "момент"
  ])('К4 (the fields): %s does not pass', (_label, change) => {
    expect(memoryFails({ ...TELEKOM_MEMORY, ...change })).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// "Грешки": 404 MEMORY_NOT_FOUND.

describe('Грешки: MEMORY_NOT_FOUND', () => {
  test('MEMORY_NOT_FOUND is an error code with 404', () => {
    expect([...ERROR_CODES]).toContain('MEMORY_NOT_FOUND'); // "404 MEMORY_NOT_FOUND"
    const status: Readonly<Record<string, number>> = ERROR_STATUS;
    expect(status['MEMORY_NOT_FOUND']).toBe(404);
  });

  test('DELETE /company-memory/{id} declares MEMORY_NOT_FOUND', () => {
    expect([...route('forget').errors]).toContain('MEMORY_NOT_FOUND'); // К7 "За непознато id отговорът е 404 MEMORY_NOT_FOUND"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К10: "Когато сравня клона с main, тогава промени има само в packages/shared/**, apps/web/src/shared/api/** и
// README.md; нова зависимост няма и apps/api не е пипан." Compares the INV-135 branch with main; skipped with a reason
// on other branches (after the merge, main is HEAD).

function git(args: string[]): string | null {
  const r = spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.trim() : null;
}

function branchName(): string {
  return process.env['GITHUB_HEAD_REF'] ?? git(['rev-parse', '--abbrev-ref', 'HEAD']) ?? '';
}

// The commit of main to compare with: the merge base with a local main, else main fetched (the CI checkout has only
// the merge commit of the PR). Main still missing after the fetch is a failure, never a skip.
function mainBase(): string {
  const local = ['origin/main', 'main'].map((ref) => git(['merge-base', 'HEAD', ref])).find((b) => b);
  if (local) return local;
  git(['fetch', '--no-tags', '--depth=1', 'origin', 'main']);
  const tip = git(['rev-parse', '--verify', '--quiet', 'FETCH_HEAD^{commit}']);
  if (tip === null || tip === '') {
    throw new Error('К10: no main to compare the branch with, even after git fetch origin main');
  }
  return git(['merge-base', 'HEAD', tip]) || tip;
}

const SKIP_REASON = 'К10 compares only the INV-135 branch with main';

const ALLOWED = [/^packages\/shared\//, /^apps\/web\/src\/shared\/api\//, /^README\.md$/]; // К10
// CLAUDE.md "Secret scan" (3): a fingerprint line in .gitleaksignore is allowed in every task.
const GITLEAKS_IGNORE = '.gitleaksignore';
const FINGERPRINT = /^[0-9a-f]{40}:(packages\/shared\/|apps\/web\/src\/shared\/api\/)[^:]+:[a-z0-9-]+:\d+$/;

describe('К10: the branch changes only the contract, the client of the web and the README', () => {
  const onBranch = () => /^inv-135\b/i.test(branchName());

  test('К10: every file changed against main is in packages/shared/**, apps/web/src/shared/api/** or README.md', (ctx) => {
    if (!onBranch()) return ctx.skip(SKIP_REASON);
    const base = mainBase();
    const tracked = (git(['diff', '--name-only', '--no-renames', base]) ?? '').split('\n');
    const untracked = (git(['ls-files', '-o', '--exclude-standard']) ?? '').split('\n');
    const changed = [...tracked, ...untracked].filter((f) => f !== '');
    const outside = changed.filter((f) => f !== GITLEAKS_IGNORE && !ALLOWED.some((re) => re.test(f)));
    expect(outside).toEqual([]); // К10; apps/api and the lockfile are outside
  });

  test('К10: apps/api is not touched', (ctx) => {
    if (!onBranch()) return ctx.skip(SKIP_REASON);
    const changed = (git(['diff', '--name-only', '--no-renames', mainBase(), '--', 'apps/api']) ?? '').split('\n');
    expect(changed.filter((f) => f !== '')).toEqual([]); // К10 "apps/api не е пипан"
  });

  test('К10: .gitleaksignore only gains comments and fingerprints of files of this contract', (ctx) => {
    if (!onBranch()) return ctx.skip(SKIP_REASON);
    const diff = (git(['diff', '--unified=0', mainBase(), '--', GITLEAKS_IGNORE]) ?? '').split('\n');
    expect(diff.filter((l) => l.startsWith('-') && !l.startsWith('---'))).toEqual([]);
    const added = diff.filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1).trim());
    expect(added.filter((l) => l !== '' && !l.startsWith('#') && !FINGERPRINT.test(l))).toEqual([]); // К10
  });

  test.for(['package.json', 'packages/shared/package.json', 'apps/web/package.json'])(
    'К10: %s has the same dependencies as on main',
    (file, ctx) => {
      if (!onBranch()) return ctx.skip(SKIP_REASON);
      const onMain = git(['show', `${mainBase()}:${file}`]);
      if (onMain === null) throw new Error(`К10: no ${file} on main`);
      type Deps = { dependencies?: unknown; devDependencies?: unknown; peerDependencies?: unknown };
      const pick = (p: Deps) => ({ d: p.dependencies, dev: p.devDependencies, peer: p.peerDependencies });
      const now = JSON.parse(readFileSync(join(repoRoot, file), 'utf8')) as Deps;
      expect(pick(now)).toEqual(pick(JSON.parse(onMain) as Deps)); // К10 "нова зависимост няма"
    },
  );
});
