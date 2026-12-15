// The number sequences in packages/shared: the routes in the registry, openapi.json and the generated hooks, the
// request, response and params schemas and the error codes. The mocks and the query key of the generated hook are
// tested in apps/web/src/services/mocks/sequences.test.ts.
//
// Contract this test assumes:
// - The two routes are records of `routes`, found by method and path without /api/v1:
//     GET   /companies/{companyId}/sequences
//     PATCH /companies/{companyId}/sequences/{kind}
//   The PATCH body is the request schema (`route.body`), the PATCH params are the params schema (`route.params`).
// - The answer of GET is a list `{ items, nextCursor }` (`listOf` of primitives.ts); the answer of PATCH is
//   one sequence.
// - The module of both routes is `invoicing`; PATCH asks for no Idempotency-Key (the key is for POST; a PATCH sends
//   `version`).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import { SEQUENCE_KINDS } from '../index.ts';
import { ERROR_CODES, ERROR_STATUS } from './errors.ts';
import type { ApiRoute } from './route.ts';
import { routes } from './routes.ts';

const LIST_PATH = '/companies/{companyId}/sequences';
const SET_START_PATH = '/companies/{companyId}/sequences/{kind}';

// The message of a start number that is empty, not digits, 0 or longer than 10 digits.
const NUMBER_MESSAGE = 'Номерът е от 1 до 10 цифри и е по-голям от 0';

// A made-up company (UUID v7).
const COMPANY_ID = '0193d4f1-2b3c-7d4e-8f5a-6b7c8d9e0f1a';

function registryRoute(method: ApiRoute['method'], path: string): ApiRoute {
  const found = routes.find((r) => r.method === method && r.path === path);
  if (found === undefined) {
    throw new Error(`no ${method} ${path} in the registry; routes: ${routes.map((r) => `${r.method} ${r.path}`).join(', ')}`);
  }
  return found;
}

const listRoute = () => registryRoute('GET', LIST_PATH);
const setStartRoute = () => registryRoute('PATCH', SET_START_PATH);

function bodySchema(): z.ZodType {
  const body = setStartRoute().body;
  if (body === undefined) throw new Error('PATCH /sequences/{kind} has no body schema');
  return body;
}

function paramsSchema(): z.ZodType {
  const params = setStartRoute().params;
  if (params === undefined) throw new Error('PATCH /sequences/{kind} has no params schema');
  return params;
}

// The messages of the issues of the field `startNumber`.
function startNumberMessages(value: unknown): string[] {
  const result = bodySchema().safeParse({ startNumber: value, version: 1 });
  if (result.success) return [];
  return result.error.issues.filter((i) => i.path[0] === 'startNumber').map((i) => i.message);
}

// A sequence after the start number is set: suggestedStartNumber is null then.
const SET_SEQUENCE = {
  kind: 'invoice',
  startNumberSetAt: '2026-12-01T08:05:00Z',
  lastNumber: '0000000151',
  lastIssueDate: '2026-12-01',
  nextNumber: '0000000152',
  suggestedStartNumber: null,
  version: 1,
};

// A sequence of a company with no number set.
const UNSET_SEQUENCE = {
  kind: 'invoice',
  startNumberSetAt: null,
  lastNumber: null,
  lastIssueDate: null,
  nextNumber: null,
  suggestedStartNumber: '0000000001',
  version: 1,
};

const list = (items: unknown[]) => ({ items, nextCursor: null });

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const generatedDir = join(repoRoot, 'apps/web/src/services/generated');

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else out.push(p);
  }
  return out;
}

describe('the two routes in the registry, openapi.json and the generated hooks', () => {
  test('GET /sequences is a read route without Idempotency-Key', () => {
    const r = listRoute();
    expect(r.access).toBe('read');
    expect(r.idempotencyKey).toBe(false); // a GET takes no Idempotency-Key
  });

  test('PATCH /sequences/{kind} is a write route with its errors', () => {
    const r = setStartRoute();
    expect(r.access).toBe('write');
    expect(r.idempotencyKey).toBe(false); // the key is for POST; PATCH sends `version`
    expect([...r.errors]).toEqual(
      expect.arrayContaining([
        'VALIDATION_FAILED',
        'START_NUMBER_ALREADY_SET', // "409 START_NUMBER_ALREADY_SET"
        'VERSION_CONFLICT', // "409 VERSION_CONFLICT"
        'START_NUMBER_TOO_LOW', // "422 START_NUMBER_TOO_LOW"
      ]),
    );
  });

  test('both routes belong to the module invoicing', () => {
    expect(listRoute().module).toBe('invoicing');
    expect(setStartRoute().module).toBe('invoicing');
  });

  test('openapi.json has GET /sequences and PATCH /sequences/{kind}', () => {
    const doc = JSON.parse(readFileSync(join(repoRoot, 'packages/shared/openapi.json'), 'utf8')) as {
      paths?: Record<string, Record<string, unknown>>;
    };
    const paths = doc.paths ?? {};
    const get = '/api/v1/companies/{companyId}/sequences';
    const patch = '/api/v1/companies/{companyId}/sequences/{kind}';
    expect(paths[get]?.['get'], `openapi.json has no GET ${get}`).toBeDefined();
    expect(paths[patch]?.['patch'], `openapi.json has no PATCH ${patch}`).toBeDefined();
  });

  // The query key of the GET hook is checked at run time in apps/web/src/services/mocks/sequences.test.ts.
  test('generated/ has a hook for each route', () => {
    const files = filesUnder(generatedDir).filter((f) => /\.tsx?$/.test(f));
    for (const r of [listRoute(), setStartRoute()]) {
      const hook = `use${r.name.charAt(0).toUpperCase()}${r.name.slice(1)}`; // Orval: operationId -> use<Name>
      const exporting = new RegExp(`export\\s+(?:const|function)\\s+${hook}\\b`);
      const file = files.find((f) => exporting.test(readFileSync(f, 'utf8')));
      expect(file, `no generated hook ${hook} for ${r.method} ${r.path}`).toBeDefined();
    }
  });
});

describe('the request schema of PATCH /sequences/{kind}', () => {
  test('"150" and "0000000150" pass', () => {
    expect(bodySchema().safeParse({ startNumber: '150', version: 1 }).success).toBe(true);
    expect(bodySchema().safeParse({ startNumber: '0000000150', version: 1 }).success).toBe(true);
  });

  test.each([
    ['"0"', '0'],
    ['""', ''],
    ['"12345678901" (11 digits)', '12345678901'],
    ['"15а" (Cyrillic а)', '15а'],
    ['the number 150 (not text)', 150],
    ['"0000000000" (zero with leading zeros)', '0000000000'], // above 0; leading zeros are not needed
  ])('%s gives "Номерът е от 1 до 10 цифри и е по-голям от 0"', (_label, value) => {
    const messages = startNumberMessages(value);
    expect(messages.length, `startNumber ${JSON.stringify(value)} passed the schema`).toBeGreaterThan(0);
    for (const m of messages) expect(m).toBe(NUMBER_MESSAGE);
  });

  test('startNumber and version are required', () => {
    expect(bodySchema().safeParse({ version: 1 }).success).toBe(false);
    expect(bodySchema().safeParse({ startNumber: '150' }).success).toBe(false); // a PATCH sends `version`
  });
});

describe('the numbers in the answer are exactly 10 digits', () => {
  test('the answer of PATCH takes an example sequence and a sequence with no number set', () => {
    const response = setStartRoute().response;
    expect(response.safeParse(SET_SEQUENCE).success).toBe(true);
    expect(response.safeParse({ ...UNSET_SEQUENCE, kind: 'protocol_117' }).success).toBe(true);
  });

  test('the answer of PATCH refuses lastNumber "151"', () => {
    const response = setStartRoute().response;
    expect(response.safeParse({ ...SET_SEQUENCE, lastNumber: '151' }).success).toBe(false);
  });

  test('the answer of GET refuses lastNumber "151" in one of the sequences', () => {
    const response = listRoute().response;
    const others = [
      { ...UNSET_SEQUENCE, kind: 'protocol_117' },
      { ...UNSET_SEQUENCE, kind: 'sales_report' },
    ];
    expect(response.safeParse(list([SET_SEQUENCE, ...others])).success).toBe(true); // the three sequences
    expect(response.safeParse(list([{ ...SET_SEQUENCE, lastNumber: '151' }, ...others])).success).toBe(false);
  });

  test('nextNumber and suggestedStartNumber are 10 digits too, and never a number', () => {
    const response = setStartRoute().response;
    // A number is text everywhere in the API, exactly 10 digits in an answer.
    expect(response.safeParse({ ...SET_SEQUENCE, nextNumber: '152' }).success).toBe(false);
    expect(response.safeParse({ ...SET_SEQUENCE, nextNumber: '00000001520' }).success).toBe(false);
    expect(response.safeParse({ ...SET_SEQUENCE, lastNumber: 151 }).success).toBe(false);
    expect(response.safeParse({ ...UNSET_SEQUENCE, suggestedStartNumber: '1' }).success).toBe(false);
  });

  test('startNumberSetAt is a moment with a time zone', () => {
    const response = setStartRoute().response;
    // A moment is ISO with a time zone, as "2026-12-01T08:05:00Z".
    expect(response.safeParse({ ...SET_SEQUENCE, startNumberSetAt: '2026-12-01T08:05:00' }).success).toBe(false);
  });

  test('kind is one of SEQUENCE_KINDS', () => {
    const response = setStartRoute().response;
    expect(response.safeParse({ ...SET_SEQUENCE, kind: 'credit_note' }).success).toBe(false);
  });
});

describe('ERROR_CODES', () => {
  test('ERROR_CODES has START_NUMBER_ALREADY_SET, START_NUMBER_TOO_LOW and START_NUMBER_REQUIRED', () => {
    expect([...ERROR_CODES]).toEqual(
      expect.arrayContaining(['START_NUMBER_ALREADY_SET', 'START_NUMBER_TOO_LOW', 'START_NUMBER_REQUIRED']),
    );
  });

  test('START_NUMBER_ALREADY_SET is 409 and START_NUMBER_TOO_LOW is 422', () => {
    const status: Readonly<Record<string, number>> = ERROR_STATUS;
    expect(status['START_NUMBER_ALREADY_SET']).toBe(409);
    expect(status['START_NUMBER_TOO_LOW']).toBe(422);
  });
});

describe('the params schema of PATCH /sequences/{kind}', () => {
  test('every kind of SEQUENCE_KINDS passes', () => {
    expect([...SEQUENCE_KINDS]).toEqual(['invoice', 'protocol_117', 'sales_report']);
    for (const kind of SEQUENCE_KINDS) {
      expect(paramsSchema().safeParse({ companyId: COMPANY_ID, kind }).success, kind).toBe(true);
    }
  });

  test.each(['credit_note', 'debit_note', 'INVOICE', 'protocol-117', ''])(
    'kind "%s" is not from SEQUENCE_KINDS and does not pass',
    (kind) => {
      expect(paramsSchema().safeParse({ companyId: COMPANY_ID, kind }).success).toBe(false);
    },
  );
});
