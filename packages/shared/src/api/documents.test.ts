// INV-116 "Документът: договор": the registry, the schemas and the error codes of the document in packages/shared.
// К1 (registry, openapi.json, Idempotency-Key, a second build changes nothing), К3 (the enums and bricks in one place,
// the Document schema takes them), К4 (the Document schema), К5 (the PATCH schema), К6 (the void schema), the table
// "Грешките", К12 (the paths the branch changes). The mocks (К7–К11) and the generated client (К2) are tested in
// apps/web/src/shared/api/mocks/document.test.ts.
//
// Contract this test assumes (the task names the routes, the fields and the texts, not every shape; say so in the PR
// if it differs, and the test author decides):
// - The six routes are records of `routes` (INV-106 registry), found by method and path without /api/v1; the name of
//   the path parameter of the document is free ({id} or {documentId}):
//     GET   /companies/{companyId}/documents/{id}            response = Document
//     PATCH /companies/{companyId}/documents/{id}            body = the PATCH schema, response = Document
//     POST  /companies/{companyId}/documents/{id}/confirm    body = { version, rememberCategory? }, Idempotency-Key
//     GET   /companies/{companyId}/documents/{id}/next       query = the filters and `step`
//     POST  /companies/{companyId}/documents/{id}/void       body = { version, reason }, Idempotency-Key
//     GET   /companies/{companyId}/categories                query = { group }
//   POST confirm and void answer 200 (the task: "200 Document"), so their `status` is 200.
// - The document routes belong to the module `documents`, /categories to `chart` (ADR-011: chart owns `categories`).
// - In an answer every field of Document is present; a field that is not required ("Задължително: не") is null when it
//   has no value. Quantity and unit price of a line are decimal text with a point (as `fxRate`, ADR-002 §8; ADR-003 §1
//   numeric(18,4)); the examples here use 4 decimals.
// - The PATCH schema refuses a field that does not change (strict object), also inside `counterparty`.
// - The code of a field error of the table "Грешките" (REASON_REQUIRED, INVALID_DATE, ...) is in `params.code` of the
//   zod issue of the field, its text in `message` (a zod custom issue: `.refine(..., { message, params: { code } })`).
//   Turning `params.code` into `details.fields[].code` is the api's job (INV-128).
// - `origin` of FieldSource is not tested here: it is the brick of INV-104 (document-bricks.ts).
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import { buildOpenApi } from '../../scripts/openapi.ts';
import {
  CURRENCIES,
  DOCUMENT_DIRECTIONS,
  DOCUMENT_KINDS,
  DOCUMENT_STATUSES,
  EXTRACTION_STATES,
  UNITS,
} from '../enums.ts';
import { ERROR_CODES, ERROR_STATUS } from './errors.ts';
import { type ApiRoute, fullPath } from './route.ts';
import { routes } from './routes.ts';

// ---------------------------------------------------------------------------------------------------------------
// The routes of the table "Маршрут | Заявка | Отговор".

const DOC = String.raw`/companies/\{companyId\}/documents/\{\w+\}`;
const ROUTES = {
  get: { method: 'GET', path: new RegExp(`^${DOC}$`) },
  patch: { method: 'PATCH', path: new RegExp(`^${DOC}$`) },
  confirm: { method: 'POST', path: new RegExp(`^${DOC}/confirm$`) },
  next: { method: 'GET', path: new RegExp(`^${DOC}/next$`) },
  void: { method: 'POST', path: new RegExp(`^${DOC}/void$`) },
  categories: { method: 'GET', path: /^\/companies\/\{companyId\}\/categories$/ },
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

function bodyOf(key: RouteKey): z.ZodType {
  const body = route(key).body;
  if (body === undefined) throw new Error(`${key} has no body schema`);
  return body;
}

function queryOf(key: RouteKey): z.ZodType {
  const query = route(key).query;
  if (query === undefined) throw new Error(`${key} has no query schema`);
  return query;
}

const documentSchema = (): z.ZodType => route('get').response; // "GET /documents/{id} | 200 Document"

// The issues of one field, with the code of the contract (params.code) and the text.
function fieldIssues(schema: z.ZodType, value: unknown, path: string): { code: unknown; message: string }[] {
  const r = schema.safeParse(value);
  if (r.success) return [];
  return r.error.issues
    .filter((i) => i.path.map(String).join('.') === path)
    .map((i) => {
      const params: unknown = 'params' in i ? i.params : undefined;
      const code = params !== null && typeof params === 'object' && 'code' in params ? params.code : undefined;
      return { code, message: i.message };
    });
}

function passes(schema: z.ZodType, value: unknown): boolean {
  const r = schema.safeParse(value);
  if (!r.success) console.log(JSON.stringify(r.error.issues.map((i) => ({ path: i.path, message: i.message }))));
  return r.success;
}

// ---------------------------------------------------------------------------------------------------------------
// The example of К4: "Телеком Тест ЕАД" (№ 0000004512, 24.11.2026, 5000 + 1000 = 6000 цента, един ред). Made-up ids
// (UUID v7, ADR-002 §8); the other values are the "Пример" column of the table of the fields.

const DOCUMENT_ID = '0193d8a1-4b2c-7e3d-9f4a-5b6c7d8e9f01';
const COUNTERPARTY_ID = '0193d8a1-4b2c-7e3d-9f4a-5b6c7d8e9f02';
const LINE_ID = '0193d8a1-4b2c-7e3d-9f4a-5b6c7d8e9f03';
const CATEGORY_ID = '0193d8a1-4b2c-7e3d-9f4a-5b6c7d8e9f04';
const EXTRACTION_ID = '0193d8a1-4b2c-7e3d-9f4a-5b6c7d8e9f05';
const FILE_ID = '0193d8a1-4b2c-7e3d-9f4a-5b6c7d8e9f06';
const JOB_ID = '0193d8a1-4b2c-7e3d-9f4a-5b6c7d8e9f07';
const USER_ID = '0193d8a1-4b2c-7e3d-9f4a-5b6c7d8e9f08';

const fromAi = (verifiedBy: string[] = []) => ({ source: 'ai', extractionId: EXTRACTION_ID, verifiedBy });

const TELEKOM_LINE = {
  id: LINE_ID,
  lineNo: 1,
  description: 'Интернет, ноември 2026', // "lines[] | Пример"
  quantity: '1.0000',
  unitCode: 'MON',
  unitPrice: '50.0000',
  netCents: 5000, // "lines[] | Пример": 5000
  vatCents: 1000, // 1000
  rateBp: 2000, // 2000
  categoryId: CATEGORY_ID,
  fieldSources: { description: fromAi() },
};

const TELEKOM = {
  id: DOCUMENT_ID,
  version: 3, // "id, version | Пример": 3
  status: 'review', // "status | Пример"
  direction: 'incoming', // "direction | Пример"
  kind: 'invoice', // "kind | Пример"
  number: '0000004512', // К4 "№ 0000004512"
  issueDate: '2026-11-24', // К4 "24.11.2026"
  taxEventDate: '2026-11-24', // "issueDate, taxEventDate, dueDate | Пример"
  dueDate: '2026-11-24', // "issueDate, taxEventDate, dueDate | Пример"
  accountingPeriod: '2026-11', // "accountingPeriod, vatPeriod | Пример"
  vatPeriod: '2026-11',
  accountingPeriodNote: null,
  counterparty: {
    id: COUNTERPARTY_ID,
    match: null, // Agent notes: "до INV-151 е null"
    name: 'Телеком Тест ЕАД', // "counterparty | Пример"
    eik: '999000214', // "counterparty | Пример"
    vatNumber: 'BG999000214', // "counterparty | Пример"
    country: 'BG', // "counterparty | Пример"
    address: 'гр. София, ул. Примерна 1',
  },
  currency: 'EUR', // "currency, fxRate | Пример"
  fxRate: '1.000000',
  netCents: 5000, // К4 "5000 + 1000 = 6000 цента"
  vatCents: 1000,
  grossCents: 6000,
  netEurCents: 5000,
  vatEurCents: 1000,
  grossEurCents: 6000, // "netEurCents ... | Пример": 6000
  totalsSource: 'printed', // "totalsSource | Пример"
  vatExemptionReason: null,
  lines: [TELEKOM_LINE], // К4 "един ред"
  fieldSources: {
    number: fromAi(), // "fieldSources | Пример": { "number": { "source": "ai" } }
    netCents: fromAi(['sums_match']),
  },
  file: { id: FILE_ID, originalName: 'faktura-telekom.pdf', mime: 'application/pdf', sizeBytes: 48213 }, // "file | Пример"
  extraction: { state: 'done', jobId: JOB_ID }, // "extraction | Пример"
  findingCounts: { blocking: 0, critical: 0, warning: 0 }, // "findingCounts | Пример": 0, 0, 0
  period: { accountingLocked: false, vatLocked: false }, // "period | Пример": false, false
  allowedActions: ['edit', 'confirm', 'void'], // "allowedActions | Пример"
  voidReason: null,
  createdAt: '2026-11-24T09:15:00Z',
  createdBy: { id: USER_ID, name: 'Мария Тестова' },
  updatedAt: '2026-11-24T09:20:00Z',
};

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const sharedSrc = join(repoRoot, 'packages/shared/src');

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else out.push(p);
  }
  return out;
}

function sharedSources(): { file: string; text: string }[] {
  return filesUnder(sharedSrc)
    .filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f))
    .map((file) => ({ file: file.slice(repoRoot.length + 1), text: readFileSync(file, 'utf8') }));
}

// ---------------------------------------------------------------------------------------------------------------
// К1

describe('К1: the six routes in the registry and in openapi.json', () => {
  test('К1: the registry has each of the six routes once', () => {
    for (const key of Object.keys(ROUTES) as RouteKey[]) expect(route(key).method).toBe(ROUTES[key].method); // К1
  });

  test('К1: confirm and void ask for Idempotency-Key; GET, PATCH and next do not', () => {
    expect(route('confirm').idempotencyKey).toBe(true); // К1; "с Idempotency-Key"
    expect(route('void').idempotencyKey).toBe(true); // К1
    for (const key of ['get', 'patch', 'next', 'categories'] as const) {
      expect(route(key).idempotencyKey, key).toBe(false); // ADR-002 §8: the key is for POST; PATCH sends `version`
    }
  });

  test('К1: the document routes belong to documents, /categories to chart', () => {
    for (const key of ['get', 'patch', 'confirm', 'next', 'void'] as const) {
      expect(route(key).module, key).toBe('documents'); // ADR-011 "documents ... documents, document_lines"
    }
    expect(route('categories').module).toBe('chart'); // ADR-011 "chart ... categories"; ADR-002 §9 "(chart, fx)"
  });

  test('К1: confirm and void answer 200, the GET and PATCH routes 200', () => {
    for (const key of Object.keys(ROUTES) as RouteKey[]) {
      expect(route(key).status ?? (route(key).method === 'POST' ? 201 : 200), key).toBe(200); // the table: "200 ..."
    }
  });

  const openapi = () =>
    JSON.parse(readFileSync(join(repoRoot, 'packages/shared/openapi.json'), 'utf8')) as {
      paths?: Record<string, Record<string, { parameters?: { name: string; in: string; required?: boolean }[] }>>;
    };

  test('К1: openapi.json has the six routes under /api/v1', () => {
    const paths = openapi().paths ?? {};
    for (const key of Object.keys(ROUTES) as RouteKey[]) {
      const r = route(key);
      expect(paths[fullPath(r)]?.[r.method.toLowerCase()], `openapi.json has no ${r.method} ${fullPath(r)}`).toBeDefined(); // К1
    }
  });

  test('К1: in openapi.json confirm and void require the header Idempotency-Key', () => {
    const paths = openapi().paths ?? {};
    for (const key of ['confirm', 'void'] as const) {
      const params = paths[fullPath(route(key))]?.['post']?.parameters ?? [];
      const header = params.find((p) => p.in === 'header' && p.name === 'Idempotency-Key');
      expect(header?.required, `${key}: no required Idempotency-Key`).toBe(true); // К1
    }
  });

  test('К1: openapi.json is the build of the registry, and a second build gives the same', () => {
    const first = JSON.parse(JSON.stringify(buildOpenApi(routes))) as unknown;
    const second = JSON.parse(JSON.stringify(buildOpenApi(routes))) as unknown;
    expect(second).toEqual(first); // К1 "Втори прогон не променя нищо"
    expect(openapi()).toEqual(first); // К1 "със схемите от регистъра"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К3

describe('К3: the enums and the bricks are in one place, and Document takes them', () => {
  // Every array literal without nested brackets in the sources of packages/shared, as its quoted strings.
  function arrayLiterals(): { file: string; values: string[] }[] {
    return sharedSources().flatMap(({ file, text }) =>
      [...text.matchAll(/\[([^[\]]*)\]/g)]
        .map((m) => [...(m[1] ?? '').matchAll(/['"`]([^'"`]+)['"`]/g)].map((v) => v[1] ?? ''))
        .filter((values) => values.length > 0)
        .map((values) => ({ file, values })),
    );
  }

  test.each([
    ['the statuses', ['uploaded', 'review', 'ready', 'posted', 'exported']], // DOCUMENT_STATUSES (INV-115)
    ['the kinds', ['invoice', 'debit_note', 'credit_note']], // DOCUMENT_KINDS (INV-115)
    ['the directions', ['incoming', 'outgoing']], // DOCUMENT_DIRECTIONS (INV-104)
    ['the extraction states', ['running', 'done', 'skipped_limit']], // EXTRACTION_STATES (INV-104)
    ['the field sources', ['ai', 'rule', 'memory', 'human']], // FIELD_SOURCES (INV-104)
    ['the checks behind the confidence', ['sums_match', 'eik_checksum', 'buyer_is_company']], // VERIFIED_BY (INV-104)
    ['the category groups', ['expense', 'income', 'movement']], // CATEGORY_GROUPS (INV-104)
  ])('К3: one list of %s in packages/shared', (_label, values) => {
    const lists = arrayLiterals().filter((a) => values.every((v) => a.values.includes(v)));
    expect(lists.map((a) => a.file)).toEqual(['packages/shared/src/enums.ts']); // К3 "всяко е на едно място"
  });

  test('К3: one schema of FieldSource and one of FindingCounts (document-bricks.ts of INV-104)', () => {
    const withVerifiedBy = sharedSources().filter(({ text }) => /\bverifiedBy\s*:\s*z\./.test(text));
    expect(withVerifiedBy.map((s) => s.file)).toEqual(['packages/shared/src/api/document-bricks.ts']); // К3
    const withBlocking = sharedSources().filter(({ text }) => /\bblocking\s*:\s*z\./.test(text));
    expect(withBlocking.map((s) => s.file)).toEqual(['packages/shared/src/api/document-bricks.ts']); // К3
  });

  // К3 "схемата Document ги внася оттам": every value of the enum passes the field, and nothing else.
  test.each([
    ['status', DOCUMENT_STATUSES, 'archived'],
    ['direction', DOCUMENT_DIRECTIONS, 'sideways'],
    ['kind', DOCUMENT_KINDS, 'bill'],
    ['currency', CURRENCIES, 'BGN'], // INV-115; "There is no lev anywhere"
  ] as const)('К3: Document.%s takes every value of its enum and refuses another', (field, values, other) => {
    for (const v of values) expect(passes(documentSchema(), { ...TELEKOM, [field]: v }), `${field} ${v}`).toBe(true); // К3
    expect(documentSchema().safeParse({ ...TELEKOM, [field]: other }).success).toBe(false); // К3
  });

  test('К3: Document.extraction.state takes every EXTRACTION_STATES value and refuses another', () => {
    for (const state of EXTRACTION_STATES) {
      expect(passes(documentSchema(), { ...TELEKOM, extraction: { state, jobId: JOB_ID } }), state).toBe(true); // К3
    }
    expect(documentSchema().safeParse({ ...TELEKOM, extraction: { state: 'pending', jobId: JOB_ID } }).success).toBe(false);
  });

  test('К3: Document.lines[].unitCode takes every UNITS code and refuses another', () => {
    for (const { code } of UNITS) {
      expect(passes(documentSchema(), { ...TELEKOM, lines: [{ ...TELEKOM_LINE, unitCode: code }] }), code).toBe(true); // К3
    }
    expect(documentSchema().safeParse({ ...TELEKOM, lines: [{ ...TELEKOM_LINE, unitCode: 'XXX' }] }).success).toBe(false);
  });

  test('К3: Document.fieldSources and findingCounts follow FieldSources and FindingCounts', () => {
    const wrongSource = { ...TELEKOM, fieldSources: { number: { ...fromAi(), source: 'model' } } };
    expect(documentSchema().safeParse(wrongSource).success).toBe(false); // К3: FieldSources (INV-104 К4)
    const wrongCheck = { ...TELEKOM, fieldSources: { number: fromAi(['percent']) } };
    expect(documentSchema().safeParse(wrongCheck).success).toBe(false); // К3: VERIFIED_BY
    const negative = { ...TELEKOM, findingCounts: { blocking: -1, critical: 0, warning: 0 } };
    expect(documentSchema().safeParse(negative).success).toBe(false); // К3: FindingCounts (INV-104 К5)
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К4

describe('К4: the Document schema', () => {
  test('К4: the example of "Телеком Тест ЕАД" passes', () => {
    expect(passes(documentSchema(), TELEKOM)).toBe(true); // К4 "тогава минава"
  });

  test.each([
    ['grossCents 60.5', { grossCents: 60.5 }], // К4 "сумата е дробна (60.5)"
    ['netCents 60.5', { netCents: 60.5 }], // К4
    ['a line with netCents 60.5', { lines: [{ ...TELEKOM_LINE, netCents: 60.5 }] }], // К4; ADR-002 §8 "цели центове"
    ['issueDate "24.11.2026"', { issueDate: '24.11.2026' }], // К4 "датата е 24.11.2026"
    ['status "archived"', { status: 'archived' }], // К4 "статусът е непознат"
  ])('К4: %s does not pass', (_label, change) => {
    expect(documentSchema().safeParse({ ...TELEKOM, ...change }).success).toBe(false); // К4 "не минава"
  });

  test('К4: a credit note with minus amounts passes', () => {
    const credit = {
      ...TELEKOM,
      kind: 'credit_note',
      netCents: -5000, // "netCents, vatCents, grossCents | цели центове; може с минус"
      vatCents: -1000,
      grossCents: -6000,
      netEurCents: -5000,
      vatEurCents: -1000,
      grossEurCents: -6000,
      lines: [{ ...TELEKOM_LINE, netCents: -5000, vatCents: -1000 }],
    };
    expect(passes(documentSchema(), credit)).toBe(true);
  });

  test('К4: a document being read, with no fields yet, passes', () => {
    // К7 "Обработва се (uploaded, running, без полета)"; Agent notes: line amounts may be null.
    const uploaded = {
      ...TELEKOM,
      status: 'uploaded',
      direction: null, // "direction | от DOCUMENT_DIRECTIONS или null"
      kind: null, // "kind | от DOCUMENT_KINDS или null"
      number: null,
      issueDate: null,
      taxEventDate: null,
      dueDate: null,
      accountingPeriod: null,
      vatPeriod: null,
      counterparty: { id: null, match: null, name: null, eik: null, vatNumber: null, country: null, address: null },
      fxRate: null,
      netCents: null,
      vatCents: null,
      grossCents: null,
      netEurCents: null,
      vatEurCents: null,
      grossEurCents: null,
      lines: [],
      fieldSources: {},
      extraction: { state: 'running', jobId: JOB_ID },
      allowedActions: [],
    };
    expect(passes(documentSchema(), uploaded)).toBe(true);
  });

  test.each([
    ['number of 31 characters', { number: '0'.repeat(31) }], // "number | до 30 знака"
    ['an EIK of 14 digits', { counterparty: { ...TELEKOM.counterparty, eik: '99900021400000' } }], // "eik до 13 цифри"
    ['an EIK with letters', { counterparty: { ...TELEKOM.counterparty, eik: '99900021A' } }], // "eik до 13 цифри"
    ['a VAT number without the two letters', { counterparty: { ...TELEKOM.counterparty, vatNumber: '999000214' } }], // "vatNumber две букви"
    ['a VAT number of 2 letters and 13 characters', { counterparty: { ...TELEKOM.counterparty, vatNumber: 'BG9990002140000' } }], // "до 12 знака"
    ['a country of three letters', { counterparty: { ...TELEKOM.counterparty, country: 'BGR' } }], // "country две букви"
    ['match "maybe"', { counterparty: { ...TELEKOM.counterparty, match: 'maybe' } }], // "match е known, new или null"
    ['totalsSource "ai"', { totalsSource: 'ai' }], // "printed или lines"
    ['allowedActions with "book"', { allowedActions: ['edit', 'book'] }], // "подмножество на edit, confirm, void, extract"; book is M4
    ['vatExemptionReason of 201 characters', { vatExemptionReason: 'а'.repeat(201) }], // "до 200 знака"
    ['a line description of 501 characters', { lines: [{ ...TELEKOM_LINE, description: 'а'.repeat(501) }] }], // "description (до 500)"
    ['201 lines', { lines: Array.from({ length: 201 }, (_v, i) => ({ ...TELEKOM_LINE, lineNo: i + 1 })) }], // "до 200 реда"
    ['accountingPeriod "2026-13"', { accountingPeriod: '2026-13' }], // "YYYY-MM"
    ['createdAt without a time zone', { createdAt: '2026-11-24T09:15:00' }], // ADR-002 §8 "моменти в ISO с часова зона"
    ['fxRate as a number', { fxRate: 1 }], // "курсът е текст с точка"
  ])('К4 (the fields): %s does not pass', (_label, change) => {
    expect(documentSchema().safeParse({ ...TELEKOM, ...change }).success).toBe(false);
  });

  test.each([
    ['match "known"', { counterparty: { ...TELEKOM.counterparty, match: 'known' } }],
    ['match "new"', { counterparty: { ...TELEKOM.counterparty, match: 'new' } }],
    ['an EIK of 13 digits', { counterparty: { ...TELEKOM.counterparty, eik: '9990002140001' } }],
    ['totalsSource "lines"', { totalsSource: 'lines' }],
    ['allowedActions with "extract"', { allowedActions: ['edit', 'extract'] }],
    ['200 lines', { lines: Array.from({ length: 200 }, (_v, i) => ({ ...TELEKOM_LINE, lineNo: i + 1 })) }],
    ['a reverse charge reason', { vatExemptionReason: 'Reverse charge' }], // "vatExemptionReason | Пример"
    ['a note on a locked month', { accountingPeriodNote: 'документ от 2026-10, месецът е заключен' }], // "Пример"
    ['a void reason', { status: 'void', voidReason: 'Качен по грешка', allowedActions: [] }], // "voidReason | Пример"
    ['no file and no extraction', { file: null, extraction: { state: 'none', jobId: null } }], // К7 "file: null, none"
  ])('К4 (the fields): %s passes', (_label, change) => {
    expect(passes(documentSchema(), { ...TELEKOM, ...change })).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К5

describe('К5: the PATCH schema takes only the fields that change, and the version', () => {
  const COUNTERPARTY_PATCH = {
    name: 'Телеком Тест ЕАД',
    eik: '999000214',
    vatNumber: 'BG999000214',
    country: 'BG',
    address: 'гр. София, ул. Примерна 1',
  };

  test('К5: the version and a changed number pass', () => {
    expect(passes(bodyOf('patch'), { version: 3, number: '0000004513' })).toBe(true); // "version и само променените полета"
  });

  test('К5: the version with the counterparty without id and match, a date and the lines pass', () => {
    const body = {
      version: 3,
      issueDate: '2026-11-25',
      counterparty: COUNTERPARTY_PATCH, // "counterparty | да (без id и match)"
      netCents: 5000,
      vatCents: 1000,
      grossCents: 6000,
    };
    expect(passes(bodyOf('patch'), body)).toBe(true);
  });

  test.each([
    ['status', { status: 'ready' }], // К5
    ['accountingPeriod', { accountingPeriod: '2026-12' }], // К5
    ['fieldSources', { fieldSources: { number: { source: 'human', verifiedBy: [] } } }], // К5
    ['counterparty.id', { counterparty: { ...COUNTERPARTY_PATCH, id: COUNTERPARTY_ID } }], // К5
    ['counterparty.match', { counterparty: { ...COUNTERPARTY_PATCH, match: 'known' } }], // "без id и match"
    ['vatPeriod', { vatPeriod: '2026-12' }], // "accountingPeriod, vatPeriod | смята ги сървърът"
    ['netEurCents', { netEurCents: 5000 }], // "netEurCents ... | смята ги сървърът"
    ['allowedActions', { allowedActions: ['edit'] }], // "allowedActions | смята го сървърът"
    ['totalsSource', { totalsSource: 'lines' }], // "totalsSource | Сменя се" is empty
  ])('К5: a PATCH with %s does not pass', (_label, change) => {
    expect(bodyOf('patch').safeParse({ version: 3, ...change }).success).toBe(false); // К5 "не минава"
  });

  test('К5: a PATCH without version does not pass', () => {
    expect(bodyOf('patch').safeParse({ number: '0000004513' }).success).toBe(false); // К5 "Без version също не минава"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К6

describe('К6: the void schema asks for a reason', () => {
  test.each([
    ['an empty reason', ''],
    ['a reason of only spaces', '   '],
  ])('К6: %s gives REASON_REQUIRED "Въведи причина"', (_label, reason) => {
    const issues = fieldIssues(bodyOf('void'), { version: 3, reason }, 'reason');
    expect(issues.length, `reason ${JSON.stringify(reason)} passed`).toBeGreaterThan(0); // К6
    expect(issues).toContainEqual({ code: 'REASON_REQUIRED', message: 'Въведи причина' }); // К6; "Грешките"
  });

  test('К6: a reason passes; without version it does not', () => {
    expect(passes(bodyOf('void'), { version: 3, reason: 'Качен по грешка' })).toBe(true); // "voidReason | Пример"
    expect(bodyOf('void').safeParse({ reason: 'Качен по грешка' }).success).toBe(false); // ADR-002 §8 "void ... праща версията"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The requests of confirm, next and /categories (the table of the routes).

describe('Маршрути: the requests of confirm, next and /categories', () => {
  test('confirm takes { version, rememberCategory? } and needs the version', () => {
    expect(passes(bodyOf('confirm'), { version: 3 })).toBe(true); // "{ version, rememberCategory? }"
    expect(passes(bodyOf('confirm'), { version: 3, rememberCategory: true })).toBe(true);
    expect(bodyOf('confirm').safeParse({ rememberCategory: true }).success).toBe(false); // ADR-002 §8 "Версия"
  });

  test('next takes the filters of the list and step next or prev', () => {
    const filters = {
      status: 'review',
      direction: 'incoming',
      kind: 'invoice',
      categoryId: CATEGORY_ID,
      period: '2026-11',
      vatPeriod: '2026-11',
      q: 'Телеком',
    };
    expect(passes(queryOf('next'), { ...filters, step: 'next' })).toBe(true); // "step=next"
    expect(passes(queryOf('next'), { step: 'prev' })).toBe(true); // "или prev"
    expect(queryOf('next').safeParse({ step: 'sideways' }).success).toBe(false);
  });

  test('next answers { nextDocumentId } with an id or null', () => {
    expect(passes(route('next').response, { nextDocumentId: DOCUMENT_ID })).toBe(true); // "200 { nextDocumentId }"
    expect(passes(route('next').response, { nextDocumentId: null })).toBe(true); // "{ nextDocumentId: null }"
  });

  test('/categories takes a group of CATEGORY_GROUPS', () => {
    for (const group of ['expense', 'income', 'movement']) expect(passes(queryOf('categories'), { group }), group).toBe(true);
    expect(queryOf('categories').safeParse({ group: 'assets' }).success).toBe(false); // "group от CATEGORY_GROUPS"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// "Грешките"

describe('Грешките: the codes, the statuses and the field errors', () => {
  test('DOCUMENT_NOT_FOUND is a new code with 404', () => {
    expect([...ERROR_CODES]).toContain('DOCUMENT_NOT_FOUND'); // "404 DOCUMENT_NOT_FOUND (нов)"
    const status: Readonly<Record<string, number>> = ERROR_STATUS;
    expect(status['DOCUMENT_NOT_FOUND']).toBe(404);
  });

  test.each([
    ['get', ['DOCUMENT_NOT_FOUND']],
    ['patch', ['VALIDATION_FAILED', 'VERSION_CONFLICT', 'PERIOD_LOCKED', 'DOCUMENT_VOID', 'DOCUMENT_NOT_FOUND']],
    [
      'confirm',
      [
        'VALIDATION_FAILED',
        'VERSION_CONFLICT',
        'EXTRACTION_IN_PROGRESS',
        'DOCUMENT_HAS_BLOCKING_FINDING',
        'PERIOD_LOCKED',
        'DOCUMENT_VOID',
        'DOCUMENT_NOT_FOUND',
        'IDEMPOTENCY_KEY_REQUIRED', // ADR-002 §8 "Без нея: 400 IDEMPOTENCY_KEY_REQUIRED"
        'IDEMPOTENCY_KEY_REUSED', // ADR-002 §8 "същият ключ с друго тяло дава 409"
      ],
    ],
    ['next', ['DOCUMENT_NOT_FOUND']],
    [
      'void',
      [
        'VALIDATION_FAILED',
        'VERSION_CONFLICT',
        'PERIOD_LOCKED',
        'DOCUMENT_VOID',
        'DOCUMENT_NOT_FOUND',
        'IDEMPOTENCY_KEY_REQUIRED',
        'IDEMPOTENCY_KEY_REUSED',
      ],
    ],
  ] as const)('the route %s declares its errors', (key, codes) => {
    expect([...route(key).errors]).toEqual(expect.arrayContaining([...codes])); // the table "Грешките"
  });

  test('a date "24.11.2026" in PATCH gives INVALID_DATE "Невалидна дата"', () => {
    const issues = fieldIssues(bodyOf('patch'), { version: 3, issueDate: '24.11.2026' }, 'issueDate');
    expect(issues).toContainEqual({ code: 'INVALID_DATE', message: 'Невалидна дата' }); // "Грешките"
  });

  test('a VAT number without the letters in PATCH gives INVALID_VAT_NUMBER "Невалиден ДДС номер"', () => {
    const body = { version: 3, counterparty: { name: 'Телеком Тест ЕАД', eik: '999000214', vatNumber: '999000214', country: 'BG', address: 'гр. София' } };
    const issues = fieldIssues(bodyOf('patch'), body, 'counterparty.vatNumber');
    expect(issues).toContainEqual({ code: 'INVALID_VAT_NUMBER', message: 'Невалиден ДДС номер' }); // "Грешките"
  });

  test('a number of 31 characters in PATCH gives TOO_LONG', () => {
    const issues = fieldIssues(bodyOf('patch'), { version: 3, number: '0'.repeat(31) }, 'number');
    expect(issues.map((i) => i.code)).toContain('TOO_LONG'); // "Грешките"; "number | до 30 знака"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К12: "Когато сравня клона с main, тогава промени има само в packages/shared/**, apps/web/src/shared/api/** и
// README.md. Нова зависимост няма; apps/api не е пипан." Compares the INV-116 branch with main; skipped with a reason on
// other branches (after the merge, main is HEAD).

function git(args: string[]): string | null {
  const r = spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.trim() : null;
}

function branchName(): string {
  return process.env['GITHUB_HEAD_REF'] ?? git(['rev-parse', '--abbrev-ref', 'HEAD']) ?? '';
}

// The commit of main to compare with. A local worktree has main: the merge base with it. The `checks` job of CI checks
// out only the merge commit of the PR (actions/checkout, default depth), so main is fetched here and HEAD is compared
// with its tip: HEAD is main plus the PR, so the diff is the PR's changes (as e2e/gitleaks-rule.test.mjs does). Main
// still missing after the fetch is a failure, never a skip (INV-205 К1: a К12 that was not checked does not pass).
function mainBase(): string {
  const local = ['origin/main', 'main'].map((ref) => git(['merge-base', 'HEAD', ref])).find((b) => b);
  if (local) return local;
  git(['fetch', '--no-tags', '--depth=1', 'origin', 'main']);
  const tip = git(['rev-parse', '--verify', '--quiet', 'FETCH_HEAD^{commit}']);
  if (tip === null || tip === '') {
    throw new Error('К12: no main to compare the branch with, even after git fetch origin main');
  }
  return git(['merge-base', 'HEAD', tip]) || tip;
}

const SKIP_REASON = 'К12 compares only the INV-116 branch with main';

const ALLOWED = [/^packages\/shared\//, /^apps\/web\/src\/shared\/api\//, /^README\.md$/]; // К12
// CLAUDE.md "Secret scan" (3): a fingerprint line in .gitleaksignore is allowed in every task.
const GITLEAKS_IGNORE = '.gitleaksignore';
const FINGERPRINT = /^[0-9a-f]{40}:(packages\/shared\/|apps\/web\/src\/shared\/api\/)[^:]+:[a-z0-9-]+:\d+$/;

describe('К12: the branch changes only the contract, the client of the web and the README', () => {
  const onBranch = () => /^inv-116\b/i.test(branchName());

  test('К12: every file changed against main is in packages/shared/**, apps/web/src/shared/api/** or README.md', (ctx) => {
    if (!onBranch()) return ctx.skip(SKIP_REASON);
    const base = mainBase();
    const tracked = (git(['diff', '--name-only', '--no-renames', base]) ?? '').split('\n');
    const untracked = (git(['ls-files', '-o', '--exclude-standard']) ?? '').split('\n');
    const changed = [...tracked, ...untracked].filter((f) => f !== '');
    const outside = changed.filter((f) => f !== GITLEAKS_IGNORE && !ALLOWED.some((re) => re.test(f)));
    expect(outside).toEqual([]); // К12; apps/api and the lockfile are outside
  });

  test('К12: .gitleaksignore only gains comments and fingerprints of files of this contract', (ctx) => {
    if (!onBranch()) return ctx.skip(SKIP_REASON);
    const diff = (git(['diff', '--unified=0', mainBase(), '--', GITLEAKS_IGNORE]) ?? '').split('\n');
    expect(diff.filter((l) => l.startsWith('-') && !l.startsWith('---'))).toEqual([]);
    const added = diff.filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1).trim());
    expect(added.filter((l) => l !== '' && !l.startsWith('#') && !FINGERPRINT.test(l))).toEqual([]); // К12
  });

  test('К12: packages/shared/package.json has the same dependencies as on main', (ctx) => {
    if (!onBranch()) return ctx.skip(SKIP_REASON);
    const onMain = git(['show', `${mainBase()}:packages/shared/package.json`]);
    if (onMain === null) throw new Error('К12: no packages/shared/package.json on main');
    type Deps = { dependencies?: unknown; devDependencies?: unknown; peerDependencies?: unknown };
    const pick = (p: Deps) => ({ d: p.dependencies, dev: p.devDependencies, peer: p.peerDependencies });
    const now = JSON.parse(readFileSync(join(repoRoot, 'packages/shared/package.json'), 'utf8')) as Deps;
    expect(pick(now)).toEqual(pick(JSON.parse(onMain) as Deps)); // К12 "Нова зависимост няма"
  });
});
