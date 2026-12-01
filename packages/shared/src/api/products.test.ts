// INV-150 "Договор: продукти и услуги": the registry, openapi.json, the generated hooks and the schemas of the products
// of a company. К1 (the five routes), К2–К6 (the schema of creation), К10 (the paths the branch may change). The mocks
// (К7, К8, К9) and the query key of the hooks are tested in apps/web/src/shared/api/mocks/products.test.ts.
//
// Contract this test assumes (the task names the routes, the fields and the error texts, not the export names; say so
// in the PR if it differs, and the test author decides):
// - The five routes are records of `routes` (INV-106 registry), found by method and path without /api/v1:
//     GET   /companies/{companyId}/products              query { q, active, cursor }
//     POST  /companies/{companyId}/products              body: the schema of creation
//     GET   /companies/{companyId}/products/{<param>}    the name of the parameter is free ("{id}" in the task)
//     PATCH /companies/{companyId}/products/{<param>}    body with `version`
//     GET   /companies/{companyId}/products/next-code    answer { code }
// - "The schema of creation" (К2–К6) is the `body` of POST /products. Its output (parse) is the normalised product:
//   `code` trimmed, `cn8Code` "00000000" for a service, the default `unitCode`, `isActive` true.
// - An error "на <поле>" is an issue of zod with the path [<поле>]; the texts are the table "Текстовете на грешките".
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { z } from 'zod';
import { describe, expect, test } from 'vitest';
import { schemaIssues } from './check.ts';
import { ERROR_CODES, ERROR_STATUS } from './errors.ts';
import type { ApiRoute } from './route.ts';
import { routes } from './routes.ts';

const LIST = '/companies/{companyId}/products'; // "Маршрути"
const NEXT_CODE = '/companies/{companyId}/products/next-code'; // "Маршрути"
const ONE = /^\/companies\/\{companyId\}\/products\/\{\w+\}$/; // "Маршрути": /products/{id}

// "Текстовете на грешките".
const REQUIRED = 'Задължително поле';
const CN8_MESSAGE = 'Кодът по КН е 8 цифри';
const PRICE_MESSAGE = 'Въведи цена с до 4 знака след запетаята';

function route(method: ApiRoute['method'], path: string | RegExp): ApiRoute {
  const found = routes.find(
    (r) => r.method === method && (typeof path === 'string' ? r.path === path : path.test(r.path)),
  );
  if (found === undefined) {
    throw new Error(
      `no ${method} ${String(path)} in the registry; routes: ${routes.map((r) => `${r.method} ${r.path}`).join(', ')}`,
    );
  }
  return found;
}

function createSchema(): z.ZodType {
  const body = route('POST', LIST).body;
  if (body === undefined) throw new Error('POST /products has no body schema');
  return body;
}

function patchSchema(): z.ZodType {
  const body = route('PATCH', ONE).body;
  if (body === undefined) throw new Error('PATCH /products/{id} has no body schema');
  return body;
}

// The output of the schema of creation for a valid input (fails the test with the issues otherwise).
function created(input: Record<string, unknown>): Record<string, unknown> {
  const result = createSchema().safeParse(input);
  if (!result.success) throw new Error(`refused: ${JSON.stringify(result.error.issues)}`);
  const data: unknown = result.data;
  if (data === null || typeof data !== 'object') throw new Error(`not an object: ${JSON.stringify(data)}`);
  return { ...data };
}

function passes(input: Record<string, unknown>): boolean {
  return createSchema().safeParse(input).success;
}

function issuesOf(input: Record<string, unknown>) {
  return schemaIssues(createSchema(), input);
}

// The examples of the table "Полетата" (Пример): a service and a goods item of a Bulgarian company.
const SERVICE = { code: '1', name: 'Консултантски услуги', kind: 'service' };
const GOODS = { code: '2', name: 'Лаптоп', kind: 'goods' };

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const generatedDir = join(repoRoot, 'apps/web/src/shared/api/generated');

function filesUnder(dir: string): string[] {
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? filesUnder(p) : [p];
  });
}

// ---------------------------------------------------------------------------------------------------------------
// К1

describe('К1: the five routes in the registry, openapi.json and the generated hooks', () => {
  test('К1: the registry has the five routes, owned by documents', () => {
    const all = [route('GET', LIST), route('POST', LIST), route('GET', ONE), route('PATCH', ONE), route('GET', NEXT_CODE)];
    for (const r of all) {
      expect(r.module, `${r.method} ${r.path}`).toBe('documents'); // Agent notes: "/products в модула documents" (ADR-011)
    }
    expect(route('GET', LIST).access).toBe('read');
    expect(route('GET', ONE).access).toBe('read');
    expect(route('GET', NEXT_CODE).access).toBe('read');
    expect(route('POST', LIST).access).toBe('write'); // "създава"
    expect(route('PATCH', ONE).access).toBe('write'); // "сменя, спира и пуска"
  });

  test('К1: POST /products asks for Idempotency-Key, the other four do not', () => {
    expect(route('POST', LIST).idempotencyKey).toBe(true); // К1 "POST /products иска Idempotency-Key"
    expect(route('GET', LIST).idempotencyKey).toBe(false); // ADR-002 §8: a GET takes no key
    expect(route('GET', ONE).idempotencyKey).toBe(false);
    expect(route('GET', NEXT_CODE).idempotencyKey).toBe(false);
    expect(route('PATCH', ONE).idempotencyKey).toBe(false); // "Маршрути": the key only on POST; PATCH sends `version`
  });

  test('К1: each route declares the errors of the table "Маршрути"', () => {
    expect(route('GET', LIST).errors).toContain('VALIDATION_FAILED'); // GET /products: 400
    expect(route('POST', LIST).errors).toEqual(expect.arrayContaining(['VALIDATION_FAILED', 'PRODUCT_CODE_EXISTS'])); // 400, 409
    expect(route('GET', ONE).errors).toContain('NOT_FOUND'); // GET /products/{id}: 404
    expect(route('PATCH', ONE).errors).toEqual(
      expect.arrayContaining(['VALIDATION_FAILED', 'NOT_FOUND', 'VERSION_CONFLICT', 'PRODUCT_CODE_EXISTS']),
    ); // PATCH: 400, 404, 409 VERSION_CONFLICT, 409 PRODUCT_CODE_EXISTS
  });

  test('К1: ERROR_CODES has PRODUCT_CODE_EXISTS with the status 409', () => {
    expect(ERROR_CODES).toContain('PRODUCT_CODE_EXISTS'); // "Маршрути": 409 PRODUCT_CODE_EXISTS
    const status: Readonly<Record<string, number>> = ERROR_STATUS;
    expect(status['PRODUCT_CODE_EXISTS']).toBe(409); // "Маршрути"
  });

  test('К1: openapi.json has the five routes, the query of the list and Idempotency-Key on POST', () => {
    type Param = { name: string; in: string; required?: boolean };
    const doc = JSON.parse(readFileSync(join(repoRoot, 'packages/shared/openapi.json'), 'utf8')) as {
      paths?: Record<string, Record<string, { parameters?: Param[] }>>;
    };
    const paths = doc.paths ?? {};
    const list = '/api/v1/companies/{companyId}/products'; // К1
    const nextCode = '/api/v1/companies/{companyId}/products/next-code'; // К1
    const one = Object.keys(paths).find((p) => /^\/api\/v1\/companies\/\{companyId\}\/products\/\{\w+\}$/.test(p));
    expect(one, 'openapi.json has no /products/{id}').toBeDefined(); // К1
    const op = (p: string | undefined, m: string) => (p === undefined ? undefined : paths[p]?.[m]);
    expect(op(list, 'get'), 'GET /products').toBeDefined(); // К1
    expect(op(list, 'post'), 'POST /products').toBeDefined(); // К1
    expect(op(one, 'get'), 'GET /products/{id}').toBeDefined(); // К1
    expect(op(one, 'patch'), 'PATCH /products/{id}').toBeDefined(); // К1
    expect(op(nextCode, 'get'), 'GET /products/next-code').toBeDefined(); // К1

    const query = (op(list, 'get')?.parameters ?? []).filter((x) => x.in === 'query').map((x) => x.name);
    expect(query.sort()).toEqual(['active', 'cursor', 'q']); // "GET /products?q=&active=&cursor="

    const header = (op(list, 'post')?.parameters ?? []).find(
      (x) => x.in === 'header' && x.name.toLowerCase() === 'idempotency-key',
    );
    expect(header, 'POST /products has no Idempotency-Key header').toBeDefined(); // К1
    expect(header?.required).toBe(true); // К1 "иска Idempotency-Key"
  });

  // The query key of each hook runs the generated functions: apps/web/src/shared/api/mocks/products.test.ts.
  test('К1: generated/ has a hook for each of the five routes', () => {
    const files = filesUnder(generatedDir).filter((f) => /\.tsx?$/.test(f));
    const all = [route('GET', LIST), route('POST', LIST), route('GET', ONE), route('PATCH', ONE), route('GET', NEXT_CODE)];
    for (const r of all) {
      const hook = `use${r.name.charAt(0).toUpperCase()}${r.name.slice(1)}`; // Orval: operationId -> use<Name>
      const exporting = new RegExp(`export\\s+(?:const|function)\\s+${hook}\\b`);
      const file = files.find((f) => exporting.test(readFileSync(f, 'utf8')));
      expect(file, `no generated hook ${hook} for ${r.method} ${r.path}`).toBeDefined(); // К1 "hooks-овете са в generated/"
    }
  });

  test('К1: the query of the list takes q, active=true and a cursor', () => {
    const q = route('GET', LIST).query;
    if (q === undefined) throw new Error('GET /products has no query schema');
    expect(q.safeParse({}).success).toBe(true); // all three are optional
    expect(q.safeParse({ q: 'лап', active: 'true', cursor: 'abc' }).success).toBe(true); // К7 "?q=лап", "?active=true"
  });

  test('К1: PATCH /products/{id} sends version: stopping a product with its version passes, without it does not', () => {
    // "Маршрути": PATCH "сменя, спира и пуска; праща version"; ADR-003 §1 "заявка със стара версия получава 409".
    expect(patchSchema().safeParse({ version: 3, isActive: false }).success).toBe(true);
    expect(patchSchema().safeParse({ isActive: false }).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К2–К6: the schema of creation.

describe('К2: cn8Code of a service', () => {
  test('К2: a service without cn8Code gets cn8Code "00000000"', () => {
    expect(created(SERVICE)['cn8Code']).toBe('00000000'); // К2; ADR-003 §5 "услугите имат 00000000"
  });

  test('К2: a service with another cn8Code is refused', () => {
    expect(passes({ ...SERVICE, cn8Code: '84713000' })).toBe(false); // К2 "услуга с друг код се отказва"
  });
});

describe('К3: cn8Code of goods', () => {
  test('К3: cn8Code "8471300" gives the error "Кодът по КН е 8 цифри" on cn8Code', () => {
    expect(issuesOf({ ...GOODS, cn8Code: '8471300' })).toContainEqual({ path: 'cn8Code', message: CN8_MESSAGE }); // К3
  });

  test('К3: cn8Code "84713000" and an empty cn8Code pass', () => {
    expect(created({ ...GOODS, cn8Code: '84713000' })['cn8Code']).toBe('84713000'); // К3
    expect(passes({ ...GOODS, cn8Code: '' })).toBe(true); // К3 "празно минава"
    expect(passes(GOODS)).toBe(true); // "Полетата": cn8Code is not required
  });
});

describe('К4: unitCode', () => {
  test('К4: unitCode "XXX" is refused', () => {
    expect(passes({ ...GOODS, unitCode: 'XXX' })).toBe(false); // К4
    expect(issuesOf({ ...GOODS, unitCode: 'XXX' }).map((i) => i.path)).toContain('unitCode'); // К4
  });

  test('К4: without unitCode goods get H87 and a service HUR', () => {
    expect(created(GOODS)['unitCode']).toBe('H87'); // К4; "Полетата": "по подразбиране H87 за стока"
    expect(created(SERVICE)['unitCode']).toBe('HUR'); // К4; "и HUR за услуга"
  });

  test('К4: a code of UNITS given by the accountant stays', () => {
    expect(created({ ...GOODS, unitCode: 'KGM' })['unitCode']).toBe('KGM'); // "Полетата": "код от UNITS" (INV-115)
  });
});

describe('К5: defaultUnitPrice', () => {
  test('К5: "-1" and "1.23456" give "Въведи цена с до 4 знака след запетаята"', () => {
    expect(issuesOf({ ...SERVICE, defaultUnitPrice: '-1' })).toContainEqual({
      path: 'defaultUnitPrice',
      message: PRICE_MESSAGE,
    }); // К5
    expect(issuesOf({ ...SERVICE, defaultUnitPrice: '1.23456' })).toContainEqual({
      path: 'defaultUnitPrice',
      message: PRICE_MESSAGE,
    }); // К5
  });

  test('К5: "100" and "0.5" pass', () => {
    expect(created({ ...SERVICE, defaultUnitPrice: '100' })['defaultUnitPrice']).toBe('100'); // К5
    expect(created({ ...GOODS, defaultUnitPrice: '0.5' })['defaultUnitPrice']).toBe('0.5'); // К5
    expect(passes({ ...GOODS, defaultUnitPrice: '1000.1234' })).toBe(true); // "Полетата": "до 4 знака след нея"
  });

  test('К5: the number 100 (not text) is refused', () => {
    expect(passes({ ...SERVICE, defaultUnitPrice: 100 })).toBe(false); // К5
  });
});

describe('К6: code', () => {
  test('К6: an empty code gives an error on code', () => {
    const issues = issuesOf({ ...SERVICE, code: '' });
    expect(issues.map((i) => i.path)).toContain('code'); // К6
    expect(issues).toContainEqual({ path: 'code', message: REQUIRED }); // "Текстовете на грешките": празно задължително поле
  });

  test('К6: a code over 35 characters gives an error on code; 35 characters pass', () => {
    const code36 = 'УСЛ-2026-КОНСУЛТАНТСКИ-УСЛУГИ-000001'; // 36 characters
    expect(code36).toHaveLength(36);
    expect(issuesOf({ ...SERVICE, code: code36 }).map((i) => i.path)).toContain('code'); // К6 "над 35 знака"
    expect(created({ ...SERVICE, code: code36.slice(0, 35) })['code']).toBe(code36.slice(0, 35)); // "до 35 знака"
  });

  test('К6: " 1 " is normalised to "1"', () => {
    expect(created({ ...SERVICE, code: ' 1 ' })['code']).toBe('1'); // К6
  });

  test('К6: a code of spaces only is empty after the trim and gives an error on code', () => {
    // "Полетата": "без интервали в началото и края" and "Задължително: да".
    expect(issuesOf({ ...SERVICE, code: '   ' }).map((i) => i.path)).toContain('code');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The other rules of "Полетата" (no criterion of their own).

describe('Полетата: name, kind and isActive', () => {
  test('an empty name gives "Задължително поле" on name; over 200 characters is refused', () => {
    expect(issuesOf({ ...SERVICE, name: '' })).toContainEqual({ path: 'name', message: REQUIRED }); // "Текстовете на грешките"
    expect(issuesOf({ ...SERVICE, name: 'К'.repeat(201) }).map((i) => i.path)).toContain('name'); // "до 200 знака"
    expect(passes({ ...SERVICE, name: 'К'.repeat(200) })).toBe(true); // "до 200 знака"
  });

  test('kind is goods or service', () => {
    expect(passes({ ...SERVICE, kind: 'asset' })).toBe(false); // "goods (Стока) или service (Услуга)"
    expect(issuesOf({ code: '1', name: 'Консултантски услуги' }).map((i) => i.path)).toContain('kind'); // "Задължително: да"
  });

  test('isActive is true by default', () => {
    expect(created(SERVICE)['isActive']).toBe(true); // "Полетата": "по подразбиране true"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К10

function git(args: string[]): string | null {
  const r = spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

const ALLOWED = [/^packages\/shared\//, /^apps\/web\/src\/shared\/api\//]; // К10
// К10 as Yoan changed it: .gitleaksignore is allowed for the fingerprint of a commit of this branch (the made-up
// Idempotency-Key of the first commit of the tests, 2ff5fcd, that the secret scan of the PR still reads). Only that:
// every line the branch adds there is a comment, empty, or a fingerprint of a file of the contract.
const GITLEAKS_IGNORE = '.gitleaksignore';
const FINGERPRINT_OF_CONTRACT = /^[0-9a-f]{40}:(packages\/shared\/|apps\/web\/src\/shared\/api\/)[^:]+:[\w-]+:\d+$/;

function mergeBase(): string | undefined {
  return ['origin/main', 'main'].map((ref) => git(['merge-base', 'HEAD', ref])).find((b) => b) ?? undefined;
}

describe('К10: the branch changes only the contract', () => {
  test('К10: every file changed against main is in packages/shared/**, apps/web/src/shared/api/** or .gitleaksignore', (ctx) => {
    const base = mergeBase();
    if (!base) {
      ctx.skip(); // no main in this checkout (a shallow clone) to compare with
      return;
    }
    const tracked = (git(['diff', '--name-only', base]) ?? '').split('\n');
    const untracked = (git(['ls-files', '--others', '--exclude-standard']) ?? '').split('\n');
    const changed = [...tracked, ...untracked].filter((f) => f !== '');
    const outside = changed.filter((f) => f !== GITLEAKS_IGNORE && !ALLOWED.some((re) => re.test(f)));
    expect(outside).toEqual([]); // К10
  });

  test('К10: .gitleaksignore only gains comments and fingerprints of files of the contract', (ctx) => {
    const base = mergeBase();
    if (!base) {
      ctx.skip(); // no main in this checkout (a shallow clone) to compare with
      return;
    }
    const diff = (git(['diff', '--unified=0', base, '--', GITLEAKS_IGNORE]) ?? '').split('\n');
    const removed = diff.filter((l) => l.startsWith('-') && !l.startsWith('---'));
    const added = diff.filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1).trim());
    expect(removed).toEqual([]); // К10: a line of main is not taken away
    const other = added.filter((l) => l !== '' && !l.startsWith('#') && !FINGERPRINT_OF_CONTRACT.test(l));
    expect(other).toEqual([]); // К10: "позволява .gitleaksignore за такъв ред", nothing else
  });
});
