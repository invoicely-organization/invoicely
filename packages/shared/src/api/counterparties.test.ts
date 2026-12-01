// INV-132 "Договор: контрагенти": the registry, openapi.json, the generated hooks and the schemas of the counterparties
// of a company. К1 (the five routes and GET /registry/eik/{eik}), К2–К7 (the schema of creation), К11 (idType). The
// mocks (К8, К9, К10) and the query keys of the hooks are tested in apps/web/src/shared/api/mocks/counterparties.test.ts;
// the answer of the api of INV-82 by the schema of GET /registry/eik/{eik} in
// apps/api/src/modules/companies/companies.registry-contract.test.ts.
//
// Contract this test assumes (the task names the routes, the fields and the error texts, not the export names):
// - The routes are records of `routes` (INV-106 registry), found by method and path without /api/v1:
//     GET   /companies/{companyId}/counterparties                       query { q, cursor }
//     POST  /companies/{companyId}/counterparties                       body: the schema of creation
//     GET   /companies/{companyId}/counterparties/{<param>}             the name of the parameter is free ("{id}")
//     PATCH /companies/{companyId}/counterparties/{<param>}             body with `version`
//     POST  /companies/{companyId}/counterparties/{<param>}/vies-check  answer { valid, checkedAt, vatNumber, returnedName }
//     GET   /registry/eik/{eik}                                         the answer of INV-82
// - "The schema of creation" (К2–К7) is the `body` of POST /counterparties; its output (parse) is the normalised
//   counterparty (the IBANs without spaces and in capitals).
// - An error "на <поле>" is an issue of zod with the path [<поле>] ("ibans.0" for the first IBAN); the texts are the
//   table "Текстовете на грешките".
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { z } from 'zod';
import { describe, expect, test } from 'vitest';
import { schemaIssues } from './check.ts';
import {
  type Counterparty,
  type CounterpartyChanges,
  type CounterpartyType,
  type NewCounterparty,
  counterpartyAfterChanges,
  counterpartyIdTypeOf,
  counterpartySchema,
  counterpartySearchTerms,
  counterpartyTypeOf,
  createCounterpartySchema,
  updateCounterpartySchema,
} from './counterparties.ts';
import { ERROR_CODES, ERROR_STATUS } from './errors.ts';
import type { ApiRoute } from './route.ts';
import { routes } from './routes.ts';
import { latinOf } from './transliteration.ts';

const LIST = '/companies/{companyId}/counterparties'; // "Маршрути"
const ONE = /^\/companies\/\{companyId\}\/counterparties\/\{\w+\}$/; // "Маршрути": /counterparties/{id}
const VIES_CHECK = /^\/companies\/\{companyId\}\/counterparties\/\{\w+\}\/vies-check$/; // "Маршрути"
const REGISTRY_EIK = '/registry/eik/{eik}'; // "Маршрути": "извън фирмата"

// "Текстовете на грешките".
const REQUIRED = 'Задължително поле';
const INVALID_EIK = 'Невалиден ЕИК';
const VAT_NOT_BG_EIK = 'ДДС номерът трябва да е BG и ЕИК-ът';
const INVALID_IBAN = 'Невалиден IBAN';
const IBAN_TWICE = 'Тази сметка вече е добавена';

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
  if (body === undefined) throw new Error('POST /counterparties has no body schema');
  return body;
}

function patchSchema(): z.ZodType {
  const body = route('PATCH', ONE).body;
  if (body === undefined) throw new Error('PATCH /counterparties/{id} has no body schema');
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

function pathsOf(input: Record<string, unknown>): string[] {
  return issuesOf(input).map((i) => i.path);
}

// The examples of the Agent notes ("Данни за mock-овете").
const KLIENT_EDNO = { type: 'bg_company', name: 'Клиент Едно ООД', eik: '999000113' };
const KUNDE = { type: 'eu_company', name: 'Kunde GmbH', country: 'DE', vatNumber: 'DE999000138' };
const IVAN = { type: 'person', name: 'Иван Тестов' };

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

function fiveRoutes(): ApiRoute[] {
  return [route('GET', LIST), route('POST', LIST), route('GET', ONE), route('PATCH', ONE), route('POST', VIES_CHECK)];
}

// ---------------------------------------------------------------------------------------------------------------
// К1

describe('К1: the five routes and GET /registry/eik/{eik} in the registry, openapi.json and generated/', () => {
  test('К1: the registry has the five routes, owned by counterparties', () => {
    for (const r of fiveRoutes()) {
      expect(r.module, `${r.method} ${r.path}`).toBe('counterparties'); // ADR-011: counterparties (L1)
    }
    expect(route('GET', LIST).access).toBe('read');
    expect(route('GET', ONE).access).toBe('read');
    expect(route('POST', LIST).access).toBe('write'); // "създава"
    expect(route('PATCH', ONE).access).toBe('write'); // "сменя"
    expect(route('POST', VIES_CHECK).access).toBe('write'); // "записва резултата"
  });

  test('К1: POST /counterparties and vies-check ask for Idempotency-Key; the GETs and PATCH do not', () => {
    expect(route('POST', LIST).idempotencyKey).toBe(true); // К1
    expect(route('POST', VIES_CHECK).idempotencyKey).toBe(true); // К1
    expect(route('GET', LIST).idempotencyKey).toBe(false); // ADR-002 §8: a GET takes no key
    expect(route('GET', ONE).idempotencyKey).toBe(false);
    expect(route('PATCH', ONE).idempotencyKey).toBe(false); // "Маршрути": PATCH sends `version`
    expect(route('GET', REGISTRY_EIK).idempotencyKey).toBe(false);
  });

  test('К1: each route declares the errors of the table "Маршрути"', () => {
    expect(route('GET', LIST).errors).toContain('VALIDATION_FAILED'); // 400
    expect(route('POST', LIST).errors).toEqual(expect.arrayContaining(['VALIDATION_FAILED', 'COUNTERPARTY_EXISTS'])); // 400, 409
    expect(route('GET', ONE).errors).toContain('NOT_FOUND'); // 404
    expect(route('PATCH', ONE).errors).toEqual(
      expect.arrayContaining(['VALIDATION_FAILED', 'NOT_FOUND', 'VERSION_CONFLICT', 'COUNTERPARTY_EXISTS']),
    ); // 400, 404, 409 VERSION_CONFLICT, 409 COUNTERPARTY_EXISTS
    expect(route('POST', VIES_CHECK).errors).toEqual(expect.arrayContaining(['VAT_NUMBER_MISSING', 'VIES_UNAVAILABLE'])); // 422, 503
  });

  test('К1: ERROR_CODES has COUNTERPARTY_EXISTS 409, VAT_NUMBER_MISSING 422 and VIES_UNAVAILABLE 503', () => {
    const status: Readonly<Record<string, number>> = ERROR_STATUS;
    const codes: readonly string[] = ERROR_CODES;
    expect(codes).toEqual(expect.arrayContaining(['COUNTERPARTY_EXISTS', 'VAT_NUMBER_MISSING', 'VIES_UNAVAILABLE']));
    expect(status['COUNTERPARTY_EXISTS']).toBe(409); // "Маршрути"
    expect(status['VAT_NUMBER_MISSING']).toBe(422); // "Маршрути"
    expect(status['VIES_UNAVAILABLE']).toBe(503); // "Маршрути"
  });

  test('К1: GET /registry/eik/{eik} is in the registry, outside the company, and is not changed', () => {
    const r = route('GET', REGISTRY_EIK);
    expect(r.module).toBe('companies'); // INV-82: the route of modules/companies
    expect(r.access).toBe('read');
  });

  test('К1: the answer of GET /registry/eik/{eik} has the form INV-82 returns', () => {
    // INV-82 (apps/api CompaniesService.lookupEik): { eik, valid, vatNumber, vies }, vies null for a wrong ЕИК, else
    // found with the name and the address, not_found or unavailable.
    const schema = route('GET', REGISTRY_EIK).response;
    const answers = [
      { eik: '999000114', valid: false, vatNumber: null, vies: null },
      {
        eik: '999000113',
        valid: true,
        vatNumber: 'BG999000113',
        vies: { status: 'found', name: 'Клиент Едно ООД', address: 'ул. Тестова 5, 1000 София' },
      },
      { eik: '999000113', valid: true, vatNumber: 'BG999000113', vies: { status: 'found', name: null, address: null } },
      { eik: '999000145', valid: true, vatNumber: null, vies: { status: 'not_found' } },
      { eik: '999000161', valid: true, vatNumber: null, vies: { status: 'unavailable' } },
    ];
    for (const answer of answers) {
      expect(schemaIssues(schema, answer), JSON.stringify(answer)).toEqual([]); // К1 "същата форма на отговора"
    }
    expect(schema.safeParse({ eik: '999000113', valid: true, vatNumber: null }).success).toBe(false); // vies is in every answer
  });

  test('К1: openapi.json has the five routes and GET /registry/eik/{eik}; the two POST ask for Idempotency-Key', () => {
    type Param = { name: string; in: string; required?: boolean };
    const doc = JSON.parse(readFileSync(join(repoRoot, 'packages/shared/openapi.json'), 'utf8')) as {
      paths?: Record<string, Record<string, { parameters?: Param[] }>>;
    };
    const paths = doc.paths ?? {};
    const list = '/api/v1/companies/{companyId}/counterparties'; // К1
    const one = Object.keys(paths).find((p) => /^\/api\/v1\/companies\/\{companyId\}\/counterparties\/\{\w+\}$/.test(p));
    const check = Object.keys(paths).find((p) =>
      /^\/api\/v1\/companies\/\{companyId\}\/counterparties\/\{\w+\}\/vies-check$/.test(p),
    );
    const op = (p: string | undefined, m: string) => (p === undefined ? undefined : paths[p]?.[m]);
    expect(op(list, 'get'), 'GET /counterparties').toBeDefined(); // К1
    expect(op(list, 'post'), 'POST /counterparties').toBeDefined(); // К1
    expect(op(one, 'get'), 'GET /counterparties/{id}').toBeDefined(); // К1
    expect(op(one, 'patch'), 'PATCH /counterparties/{id}').toBeDefined(); // К1
    expect(op(check, 'post'), 'POST /counterparties/{id}/vies-check').toBeDefined(); // К1
    expect(op('/api/v1/registry/eik/{eik}', 'get'), 'GET /registry/eik/{eik}').toBeDefined(); // К1

    const query = (op(list, 'get')?.parameters ?? []).filter((x) => x.in === 'query').map((x) => x.name);
    expect(query.sort()).toEqual(['cursor', 'q']); // "GET /counterparties?q=&cursor="

    for (const [path, method] of [
      [list, 'post'],
      [check, 'post'],
    ] as const) {
      const header = (op(path, method)?.parameters ?? []).find(
        (x) => x.in === 'header' && x.name.toLowerCase() === 'idempotency-key',
      );
      expect(header, `${method} ${String(path)} has no Idempotency-Key header`).toBeDefined(); // К1
      expect(header?.required).toBe(true); // К1 "искат Idempotency-Key"
    }
  });

  test('К1: generated/ has a hook for each of the five routes and for GET /registry/eik/{eik}', () => {
    const files = filesUnder(generatedDir).filter((f) => /\.tsx?$/.test(f));
    for (const r of [...fiveRoutes(), route('GET', REGISTRY_EIK)]) {
      const hook = `use${r.name.charAt(0).toUpperCase()}${r.name.slice(1)}`; // Orval: operationId -> use<Name>
      const exporting = new RegExp(`export\\s+(?:const|function)\\s+${hook}\\b`);
      const file = files.find((f) => exporting.test(readFileSync(f, 'utf8')));
      expect(file, `no generated hook ${hook} for ${r.method} ${r.path}`).toBeDefined(); // К1 "hooks-овете са в generated/"
    }
  });

  test('К1: the query of the list takes q and a cursor', () => {
    const q = route('GET', LIST).query;
    if (q === undefined) throw new Error('GET /counterparties has no query schema');
    expect(q.safeParse({}).success).toBe(true);
    expect(q.safeParse({ q: 'клиент', cursor: 'abc' }).success).toBe(true); // "?q=&cursor="
  });

  test('К1: PATCH /counterparties/{id} sends version: a new city with its version passes, without it does not', () => {
    expect(patchSchema().safeParse({ version: 1, city: 'Пловдив' }).success).toBe(true); // "праща version"
    expect(patchSchema().safeParse({ city: 'Пловдив' }).success).toBe(false); // ADR-002 §8 "Версия"
  });

  test('К1: the answer of vies-check is { valid, checkedAt, vatNumber, returnedName }', () => {
    const schema = route('POST', VIES_CHECK).response;
    const answer = { valid: true, checkedAt: '2026-12-01T08:05:00Z', vatNumber: 'DE999000138', returnedName: 'Kunde GmbH' };
    expect(schemaIssues(schema, answer)).toEqual([]); // "Отговорът на vies-check"
    expect(schemaIssues(schema, { ...answer, valid: false, returnedName: null })).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К2–К7: the schema of creation.

describe('К2: the ЕИК of a Bulgarian company', () => {
  test('К2: bg_company with ЕИК 999000114 gives "Невалиден ЕИК" on eik', () => {
    expect(issuesOf({ ...KLIENT_EDNO, eik: '999000114' })).toContainEqual({ path: 'eik', message: INVALID_EIK }); // К2
  });

  test('К2: bg_company with ЕИК 999000113 passes', () => {
    expect(created(KLIENT_EDNO)['eik']).toBe('999000113'); // К2
  });

  test('К2: a wrong length is "Невалиден ЕИК"; 13 digits with the right check digits pass', () => {
    expect(issuesOf({ ...KLIENT_EDNO, eik: '99900011' })).toContainEqual({ path: 'eik', message: INVALID_EIK }); // "9 или 13 цифри"
    expect(passes({ ...KLIENT_EDNO, eik: '1750747520004' })).toBe(true); // INV-82: 13 digits of a branch
  });

  test('К2: bg_company without ЕИК gives "Задължително поле" on eik', () => {
    expect(issuesOf({ type: 'bg_company', name: 'Клиент Едно ООД' })).toContainEqual({ path: 'eik', message: REQUIRED }); // "да при bg_company"
  });
});

describe('К3: the VAT number of a Bulgarian company', () => {
  test('К3: ЕИК 999000113 and vatNumber "BG999000120" give the error on vatNumber', () => {
    expect(issuesOf({ ...KLIENT_EDNO, vatNumber: 'BG999000120' })).toContainEqual({
      path: 'vatNumber',
      message: VAT_NOT_BG_EIK,
    }); // К3
  });

  test('К3: BG999000113 passes; a VAT number without BG gives the same error', () => {
    expect(created({ ...KLIENT_EDNO, vatNumber: 'BG999000113' })['vatNumber']).toBe('BG999000113'); // "BG и първите 9 цифри на ЕИК"
    expect(issuesOf({ ...KLIENT_EDNO, vatNumber: '999000113' })).toContainEqual({
      path: 'vatNumber',
      message: VAT_NOT_BG_EIK,
    });
  });

  test('К3: a branch of 13 digits has the VAT number of the first 9', () => {
    expect(passes({ ...KLIENT_EDNO, eik: '1750747520004', vatNumber: 'BG175074752' })).toBe(true); // "първите 9 цифри на ЕИК"
  });
});

describe('К4: the VAT number of a company from the EU', () => {
  test('К4: country DE and vatNumber "FR999000138" give "ДДС номерът трябва да започва с DE"', () => {
    expect(issuesOf({ ...KUNDE, vatNumber: 'FR999000138' })).toContainEqual({
      path: 'vatNumber',
      message: 'ДДС номерът трябва да започва с DE',
    }); // К4
  });

  test('К4: DE999000138 passes', () => {
    expect(created(KUNDE)['vatNumber']).toBe('DE999000138'); // К4; "Пример"
  });

  test('К4: country GR asks for EL', () => {
    expect(issuesOf({ ...KUNDE, country: 'GR', vatNumber: 'GR999000138' })).toContainEqual({
      path: 'vatNumber',
      message: 'ДДС номерът трябва да започва с EL',
    }); // К4 "с country GR се иска EL"
    expect(passes({ ...KUNDE, country: 'GR', vatNumber: 'EL999000138' })).toBe(true); // К4
  });

  test('К4: after the code 2 to 12 letters or digits', () => {
    expect(pathsOf({ ...KUNDE, vatNumber: 'DE1' })).toContain('vatNumber'); // "2 до 12 букви или цифри"
    expect(pathsOf({ ...KUNDE, vatNumber: 'DE1234567890123' })).toContain('vatNumber'); // 13 after the code
    expect(passes({ ...KUNDE, vatNumber: 'DE12' })).toBe(true);
    expect(passes({ ...KUNDE, vatNumber: 'DE123456789012' })).toBe(true);
    expect(passes({ ...KUNDE, country: 'NL', vatNumber: 'NL999000138B01' })).toBe(true); // letters after the code
  });

  test('К4: a company from the EU without a VAT number passes', () => {
    expect(passes({ type: 'eu_company', name: 'Kunde GmbH', country: 'DE' })).toBe(true); // "vatNumber: не"
  });
});

describe('К5: a person has no ЕИК and no VAT number', () => {
  test('К5: person with eik is refused on eik', () => {
    expect(pathsOf({ ...IVAN, eik: '999000113' })).toContain('eik'); // К5
  });

  test('К5: person with vatNumber is refused on vatNumber', () => {
    expect(pathsOf({ ...IVAN, vatNumber: 'BG999000113' })).toContain('vatNumber'); // К5
  });

  test('К5: person with only the name passes', () => {
    expect(created(IVAN)['type']).toBe('person'); // К5
  });
});

describe('К6: the IBANs', () => {
  test('К6: "BG75FINV91501012345679" gives "Невалиден IBAN" on ibans.0', () => {
    expect(issuesOf({ ...KLIENT_EDNO, ibans: ['BG75FINV91501012345679'] })).toContainEqual({
      path: 'ibans.0',
      message: INVALID_IBAN,
    }); // К6
  });

  test('К6: "bg75 finv 9150 1012 3456 78" passes and is BG75FINV91501012345678', () => {
    expect(created({ ...KLIENT_EDNO, ibans: ['bg75 finv 9150 1012 3456 78'] })['ibans']).toEqual([
      'BG75FINV91501012345678',
    ]); // К6 "се нормализира"
  });

  test('К6: the same IBAN twice gives "Тази сметка вече е добавена"', () => {
    const issues = issuesOf({ ...KLIENT_EDNO, ibans: ['BG75FINV91501012345678', 'bg75 finv 9150 1012 3456 78'] });
    expect(issues).toContainEqual({ path: 'ibans.1', message: IBAN_TWICE }); // К6
  });

  test('К6: without ibans the list is empty', () => {
    expect(created(KLIENT_EDNO)['ibans']).toEqual([]); // "ibans: не; списък"
  });
});

describe('К7: the dates of a related party', () => {
  test('К7: relatedPartyTo before relatedPartyFrom gives the error on relatedPartyTo', () => {
    const paths = pathsOf({ ...KLIENT_EDNO, relatedPartyFrom: '2026-06-01', relatedPartyTo: '2026-01-01' });
    expect(paths).toContain('relatedPartyTo'); // К7
    expect(paths).not.toContain('relatedPartyFrom');
  });

  test('К7: "до" on the day of "от", or after it, passes; "от" alone passes', () => {
    expect(passes({ ...KLIENT_EDNO, relatedPartyFrom: '2026-01-01', relatedPartyTo: '2026-01-01' })).toBe(true); // "не е преди"
    expect(passes({ ...KLIENT_EDNO, relatedPartyFrom: '2026-01-01', relatedPartyTo: '2026-12-31' })).toBe(true);
    expect(passes({ ...KLIENT_EDNO, relatedPartyFrom: '2026-01-01' })).toBe(true); // "Пример" 2026-01-01
  });

  test('К7: a date that is not YYYY-MM-DD is refused', () => {
    expect(pathsOf({ ...KLIENT_EDNO, relatedPartyFrom: '01.01.2026' })).toContain('relatedPartyFrom'); // "дати"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К11

describe('К11: idType in the schema of the answer', () => {
  const answer = {
    id: '0193d132-0001-7a00-8000-000000000001',
    type: 'bg_company',
    idType: 10,
    name: 'Клиент Едно ООД',
    nameLatin: null,
    eik: '999000113',
    vatNumber: 'BG999000113',
    registrationNumber: null,
    country: 'BG',
    street: 'ул. Тестова',
    streetNumber: '5',
    city: 'София',
    postalCode: '1000',
    region: null,
    ibans: ['BG75FINV91501012345678'],
    relatedPartyFrom: null,
    relatedPartyTo: null,
    lastViesCheck: null,
    version: 1,
  };

  test('К11: the allowed values of idType are exactly 10, 11, 12, 14 and 15', () => {
    const schema = route('GET', ONE).response;
    expect(schemaIssues(schema, answer)).toEqual([]); // the answer of the task passes
    const allowed = Array.from({ length: 100 }, (_, n) => n).filter(
      (n) => schema.safeParse({ ...answer, idType: n }).success,
    );
    expect(allowed).toEqual([10, 11, 12, 14, 15]); // К11
    expect(schema.safeParse({ ...answer, idType: '10' }).success).toBe(false); // a number, not text
  });

  test('К11: the list answers the same counterparty', () => {
    expect(schemaIssues(route('GET', LIST).response, { items: [answer], nextCursor: null })).toEqual([]);
  });

  test('lastViesCheck is { valid, checkedAt, returnedName } or null', () => {
    const schema = route('GET', ONE).response;
    const check = { valid: true, checkedAt: '2026-12-01T08:05:00Z', returnedName: 'Клиент Едно ООД' };
    expect(schemaIssues(schema, { ...answer, lastViesCheck: check })).toEqual([]); // "Само в отговора"
    expect(schemaIssues(schema, { ...answer, lastViesCheck: { ...check, returnedName: null } })).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The other rules of "Полетата" (no criterion of their own).

describe('Полетата: type, name and the fields of each type', () => {
  test('type is bg_company by default', () => {
    expect(created({ name: 'Клиент Едно ООД', eik: '999000113' })['type']).toBe('bg_company'); // "по подразбиране bg_company"
  });

  test('an empty name gives "Задължително поле" on name; over 200 characters is refused', () => {
    expect(issuesOf({ ...KLIENT_EDNO, name: '' })).toContainEqual({ path: 'name', message: REQUIRED }); // "Текстовете на грешките"
    expect(pathsOf({ ...KLIENT_EDNO, name: 'К'.repeat(201) })).toContain('name'); // "до 200 знака"
    expect(passes({ ...KLIENT_EDNO, name: 'К'.repeat(200), nameLatin: 'K'.repeat(200) })).toBe(true);
    expect(pathsOf({ ...KLIENT_EDNO, nameLatin: 'K'.repeat(201) })).toContain('nameLatin'); // "до 200 знака"
  });

  test('a company from the EU or outside it has no ЕИК', () => {
    expect(pathsOf({ ...KUNDE, eik: '999000113' })).toContain('eik'); // "при другите го няма"
    expect(pathsOf({ type: 'non_eu_company', name: 'Client Inc.', country: 'US', eik: '999000113' })).toContain('eik');
  });

  test('registrationNumber only for a company outside the EU, up to 35 characters', () => {
    expect(passes({ type: 'non_eu_company', name: 'Client Inc.', country: 'US', registrationNumber: '99-0001450' })).toBe(true); // "Пример"
    expect(pathsOf({ type: 'non_eu_company', name: 'Client Inc.', country: 'US', registrationNumber: '9'.repeat(36) })).toContain(
      'registrationNumber',
    ); // "до 35 знака"
    expect(pathsOf({ ...KLIENT_EDNO, registrationNumber: '99-0001450' })).toContain('registrationNumber'); // "само при non_eu_company"
    expect(pathsOf({ ...KUNDE, registrationNumber: '99-0001450' })).toContain('registrationNumber');
    expect(pathsOf({ ...IVAN, registrationNumber: '99-0001450' })).toContain('registrationNumber');
  });

  test('an empty ЕИК, VAT number or registration number of a type without it is no value, not an error', () => {
    // A form sends "" for a field it hides; only a value is refused (К5).
    expect(passes({ ...IVAN, eik: '', vatNumber: '', registrationNumber: '' })).toBe(true);
    expect(passes({ ...IVAN, eik: null, vatNumber: null })).toBe(true);
  });
});

describe('Полетата: the country of each type', () => {
  test('bg_company is always BG', () => {
    expect(created(KLIENT_EDNO)['country']).toBe('BG'); // "bg_company е винаги BG"
    expect(pathsOf({ ...KLIENT_EDNO, country: 'DE' })).toContain('country');
  });

  test('eu_company is a country of the EU other than BG', () => {
    expect(pathsOf({ ...KUNDE, country: 'BG', vatNumber: 'BG999000113' })).toContain('country'); // "държава от ЕС без BG"
    expect(pathsOf({ ...KUNDE, country: 'US', vatNumber: undefined })).toContain('country');
    expect(issuesOf({ type: 'eu_company', name: 'Kunde GmbH' })).toContainEqual({ path: 'country', message: REQUIRED }); // "Задължително: да"
  });

  test('non_eu_company is a country outside the EU', () => {
    expect(created({ type: 'non_eu_company', name: 'Client Inc.', country: 'US' })['country']).toBe('US');
    expect(pathsOf({ type: 'non_eu_company', name: 'Client Inc.', country: 'DE' })).toContain('country'); // "извън ЕС"
    expect(pathsOf({ type: 'non_eu_company', name: 'Client Inc.', country: 'BG' })).toContain('country');
    expect(issuesOf({ type: 'non_eu_company', name: 'Client Inc.' })).toContainEqual({ path: 'country', message: REQUIRED });
  });

  test('a person is from BG unless a country is given', () => {
    // INV-138 shows no "Държава" for a person; the examples of the task are in Bulgaria (Иван Тестов, 4000 Пловдив).
    expect(created(IVAN)['country']).toBe('BG');
    expect(created({ ...IVAN, country: 'DE' })['country']).toBe('DE');
  });

  test('a country is a code of 2 letters; small letters are made capitals', () => {
    expect(created({ ...KUNDE, country: 'de' })['country']).toBe('DE'); // "ISO код"
    expect(pathsOf({ ...KUNDE, country: 'Germany' })).toContain('country');
  });

  test('the 27 countries of the EU: every one but BG is a country of a company from the EU', () => {
    // Междуинституционално ръководство за изготвяне на публикациите, 7.1.1 (style-guide.europa.eu, read on 01.12.2026).
    const eu = ['BE', 'CZ', 'DK', 'DE', 'EE', 'IE', 'GR', 'ES', 'FR', 'HR', 'IT', 'CY', 'LV', 'LT', 'LU', 'HU', 'MT', 'NL', 'AT', 'PL', 'PT', 'RO', 'SI', 'SK', 'FI', 'SE'];
    for (const country of eu) {
      expect(passes({ type: 'eu_company', name: 'Kunde GmbH', country }), country).toBe(true);
      expect(passes({ type: 'non_eu_company', name: 'Client Inc.', country }), country).toBe(false);
    }
    for (const country of ['US', 'GB', 'CH', 'NO', 'TR', 'RS', 'MK']) {
      expect(passes({ type: 'eu_company', name: 'Kunde GmbH', country }), country).toBe(false);
      expect(passes({ type: 'non_eu_company', name: 'Client Inc.', country }), country).toBe(true);
    }
  });
});

describe('Полетата: the address', () => {
  test('the address is not required; each part is up to 100 characters', () => {
    expect(passes(KLIENT_EDNO)).toBe(true); // "Задължително: не"
    for (const field of ['street', 'streetNumber', 'city', 'postalCode', 'region']) {
      const value = field === 'postalCode' ? '1'.repeat(101) : 'у'.repeat(101);
      expect(pathsOf({ type: 'non_eu_company', name: 'Client Inc.', country: 'US', [field]: value }), field).toContain(field); // "до 100 знака всяко"
    }
  });

  test('the Bulgarian postal code is 4 digits', () => {
    expect(passes({ ...KLIENT_EDNO, street: 'ул. Тестова', streetNumber: '5', city: 'София', postalCode: '1000' })).toBe(true); // "Пример"
    expect(pathsOf({ ...KLIENT_EDNO, postalCode: '10000' })).toContain('postalCode'); // "за BG е 4 цифри"
    expect(passes({ ...KUNDE, postalCode: '10115', city: 'Berlin', street: 'Teststraße', streetNumber: '1' })).toBe(true); // Kunde GmbH
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The rules the api (INV-143) and the mock share.

describe('the rules the api and the mock share', () => {
  test('counterpartyIdTypeOf: 10, 11 or 14, 12 or 15, 15 (INV-143 "id_type се извежда на сървъра")', () => {
    const of = (type: CounterpartyType, vatNumber: string | null, registrationNumber: string | null) =>
      counterpartyIdTypeOf({ type, vatNumber, registrationNumber });
    expect(of('bg_company', null, null)).toBe(10);
    expect(of('bg_company', 'BG999000113', null)).toBe(10);
    expect(of('eu_company', 'DE999000138', null)).toBe(11);
    expect(of('eu_company', null, null)).toBe(14);
    expect(of('non_eu_company', null, '99-0001450')).toBe(12);
    expect(of('non_eu_company', null, null)).toBe(15);
    expect(of('person', null, null)).toBe(15);
  });

  test('counterpartyTypeOf: is_person and country give the type back (ADR-003 §5)', () => {
    expect(counterpartyTypeOf({ isPerson: true, country: 'BG' })).toBe('person');
    expect(counterpartyTypeOf({ isPerson: false, country: 'BG' })).toBe('bg_company');
    expect(counterpartyTypeOf({ isPerson: false, country: 'GR' })).toBe('eu_company');
    expect(counterpartyTypeOf({ isPerson: false, country: 'US' })).toBe('non_eu_company');
  });

  test('counterpartySearchTerms: the text in small letters and its transliteration', () => {
    expect(counterpartySearchTerms(' Клиент ')).toEqual(['клиент', 'klient']);
    expect(counterpartySearchTerms('DE999')).toEqual(['de999']);
    expect(counterpartySearchTerms('  ')).toEqual([]);
  });

  test('latinOf: Закон за транслитерацията чл. 4 and чл. 5', () => {
    expect(latinOf('Кунде')).toBe('Kunde');
    expect(latinOf('Щастливец Жоро Цонев')).toBe('Shtastlivets Zhoro Tsonev'); // чл. 4
    expect(latinOf('Джулия')).toBe('Dzhulia'); // чл. 5, ал. 1, т. 1 and ал. 2: "ия" at the end of a word
    expect(latinOf('Ямбол ия')).toBe('Yambol ia');
    expect(latinOf('Мариян')).toBe('Mariyan'); // "ия" not at the end
    expect(latinOf('Kunde GmbH 999')).toBe('Kunde GmbH 999');
  });

  test('counterpartyAfterChanges: the stored fields and the changed ones; the type drops the old identifiers', () => {
    const stored = { ...newCounterparty(KLIENT_EDNO), id: '0193d132-0001-7a00-8000-000000000001', idType: 10, lastViesCheck: null, version: 1 } as const;
    const current = counterpartyFromSchema(stored);
    const city = created({ ...counterpartyAfterChanges(current, changes({ version: 1, city: 'Пловдив' })) });
    expect(city).toMatchObject({ eik: '999000113', city: 'Пловдив', name: 'Клиент Едно ООД' });
    const person = counterpartyAfterChanges(current, changes({ version: 1, type: 'person' }));
    expect(person).toMatchObject({ type: 'person', eik: null, vatNumber: null, country: null });
    expect(created({ ...person })['country']).toBe('BG');
    expect(created({ ...counterpartyAfterChanges(current, changes({ version: 1, nameLatin: '' })) })['nameLatin']).toBeNull(); // empty clears
  });
});

function newCounterparty(input: Record<string, unknown>): NewCounterparty {
  return createCounterpartySchema.parse(
    Object.fromEntries(Object.entries(input).filter(([, v]) => v !== null)),
  );
}

function counterpartyFromSchema(value: unknown): Counterparty {
  return counterpartySchema.parse(value);
}

function changes(input: Record<string, unknown>): CounterpartyChanges {
  return updateCounterpartySchema.parse(input);
}
