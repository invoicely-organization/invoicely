// INV-116 "Документът: договор": the MSW mocks of the document and the categories (К7–К11) and the generated client
// (К2). The registry and the schemas are tested in packages/shared/src/api/documents.test.ts.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - The mocks are in `handlers` (handlers.ts), under the resource names `document` and `categories` of
//   `handlersByResource` (the task: "ресурсите document и categories"), and answer the address of the api.
// - The file of the document mocks (mocks/document.ts as the task names it, or mocks/document.mocks.ts as the other
//   resources) exports `documentMockIds`: the id of the mock document of each case of К7 and К8, under these keys:
//     processing          „Обработва се“: uploaded, extraction running, no fields
//     reviewDone          „За преглед“, extraction done: Телеком, every field from AI
//     reviewFailed        „За преглед“, extraction failed
//     reviewSkippedLimit  „За преглед“, extraction skipped_limit
//     reviewOff           „За преглед“, extraction off
//     ready               „Неосчетоводен“: Гориво, two lines, the number from a human
//     noFile              no file (file null, extraction none)
//     blockingFinding     one blocking finding
//     lockedPeriod        in a locked month
//     posted, exported    „Осчетоводен“, „Експортиран“
//     voided              „Анулиран“ with a reason
//     versionConflict     the document whose PATCH answers 409 VERSION_CONFLICT (К8)
//   The mocks are per id, for any companyId; an id the mocks do not know answers 404 DOCUMENT_NOT_FOUND.
// - The query keys come from the generated `get<Name>QueryKey(pathParams..., query?)` (Orval, operationId = `name` of
//   the route), as in the tests of INV-115 and INV-160.
import { getResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { responseIssues, routes, type ApiRoute } from '@invoicely/shared';
import { apiBaseUrl } from '../../../config';
import * as generated from '../generated';
import { enabledResources } from './enabled';
import { handlers, handlersByResource } from './handlers';

// ---------------------------------------------------------------------------------------------------------------
// The routes, by method and path without /api/v1 (the name of the document parameter is free).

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
  const found = routes.find((r) => r.method === method && path.test(r.path));
  if (found === undefined) throw new Error(`no ${method} ${String(path)} in the registry`);
  return found;
}

// Made-up company and ids (UUID v7, ADR-002 §8).
const COMPANY_ID = '0193e2b4-6c5d-7e8f-9a0b-1c2d3e4f5a61';
const UNKNOWN_DOCUMENT_ID = '0193e2b4-6c5d-7e8f-9a0b-1c2d3e4f5a62';

// ---------------------------------------------------------------------------------------------------------------
// The ids of the mock documents (the file of the document mocks, either name).

const CASES = [
  'processing',
  'reviewDone',
  'reviewFailed',
  'reviewSkippedLimit',
  'reviewOff',
  'ready',
  'noFile',
  'blockingFinding',
  'lockedPeriod',
  'posted',
  'exported',
  'voided',
  'versionConflict',
] as const;
type Case = (typeof CASES)[number];

const documentMockModules: Record<string, unknown> = import.meta.glob(['./document.ts', './document.mocks.ts'], {
  eager: true,
});

function mockId(c: Case): string {
  for (const mod of Object.values(documentMockModules)) {
    const ids: unknown = mod !== null && typeof mod === 'object' && 'documentMockIds' in mod ? mod.documentMockIds : undefined;
    if (ids !== null && typeof ids === 'object' && c in ids) {
      const id: unknown = Reflect.get(ids, c);
      if (typeof id === 'string') return id;
    }
  }
  throw new Error(`no documentMockIds.${c} in mocks/document.ts or mocks/document.mocks.ts`);
}

// ---------------------------------------------------------------------------------------------------------------
// Calling the mocks.

type Json = Record<string, unknown>;
const isJson = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
const obj = (v: unknown): Json => (isJson(v) ? v : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

async function callMock(
  method: 'GET' | 'PATCH' | 'POST',
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: unknown }> {
  const url = new URL(`/api/v1${path}`, apiBaseUrl).href;
  const init: RequestInit =
    body === undefined
      ? { method, headers }
      : { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } };
  const res = await getResponse([...handlers], new Request(url, init));
  if (res === undefined) throw new Error(`no mock answers ${method} ${url}`);
  const text = await res.text();
  return { status: res.status, body: text === '' ? undefined : JSON.parse(text) };
}

const docPath = (id: string) => `/companies/${COMPANY_ID}/documents/${id}`;

async function getDocument(c: Case): Promise<Json> {
  const { status, body } = await callMock('GET', docPath(mockId(c)));
  expect(status, `GET ${c}`).toBe(200); // "GET /documents/{id} | 200 Document"
  expect(responseIssues(route('get'), status, body), c).toEqual([]); // К11 "минава през zod схемата си"
  return obj(body);
}

// The text of a name: a plain string or { id, name }.
const nameOf = (v: unknown): unknown => (isJson(v) ? v['name'] : v);

// ---------------------------------------------------------------------------------------------------------------
// К7

describe('К7: the mock has a document for each case', () => {
  test('К7: „Обработва се“: uploaded, extraction running, without fields', async () => {
    const d = await getDocument('processing');
    expect(d['status']).toBe('uploaded'); // К7
    expect(obj(d['extraction'])['state']).toBe('running'); // К7
    expect([d['number'], d['issueDate'], d['grossCents']]).toEqual([null, null, null]); // К7 "без полета"
    expect(arr(d['lines'])).toEqual([]); // К7 "без полета"
  });

  test('К7: „За преглед“ with done: Телеком, every field from AI, checked by sums_match, eik_checksum, buyer_is_company', async () => {
    const d = await getDocument('reviewDone');
    expect(d['status']).toBe('review'); // К7
    expect(obj(d['extraction'])['state']).toBe('done'); // К7
    // К4 "Телеком Тест ЕАД (№ 0000004512, 24.11.2026, 5000 + 1000 = 6000 цента, един ред)"; the "Пример" column.
    expect(obj(d['counterparty'])).toMatchObject({ name: 'Телеком Тест ЕАД', eik: '999000214', vatNumber: 'BG999000214', country: 'BG' });
    expect(d).toMatchObject({ number: '0000004512', issueDate: '2026-11-24', netCents: 5000, vatCents: 1000, grossCents: 6000 });
    expect(arr(d['lines'])).toHaveLength(1); // К4 "един ред"
    const sources = Object.values(obj(d['fieldSources'])).map(obj);
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.map((s) => s['source'])).toEqual(sources.map(() => 'ai')); // К7 "всички полета от AI"
    const checks = new Set(sources.flatMap((s) => arr(s['verifiedBy'])));
    for (const c of ['sums_match', 'eik_checksum', 'buyer_is_company']) expect([...checks]).toContain(c); // К7
  });

  test.each([
    ['reviewFailed', 'failed'],
    ['reviewSkippedLimit', 'skipped_limit'],
    ['reviewOff', 'off'],
  ] as const)('К7: „За преглед“ (%s) with the extraction %s', async (c, state) => {
    const d = await getDocument(c);
    expect(d['status']).toBe('review'); // К7
    expect(obj(d['extraction'])['state']).toBe(state); // К7 "с failed, със skipped_limit и с off"
  });

  test('К7: „Неосчетоводен“: Гориво, two lines, the number from a human', async () => {
    const d = await getDocument('ready');
    expect(d['status']).toBe('ready'); // К7; Agent notes "ready „Неосчетоводен“"
    expect(arr(d['lines'])).toHaveLength(2); // К7 "два реда"
    expect(obj(obj(d['fieldSources'])['number'])['source']).toBe('human'); // К7 "номерът е с източник human"
  });

  test('К7: a document without a file: file null, extraction none', async () => {
    const d = await getDocument('noFile');
    expect(d['file']).toBeNull(); // К7 "file: null"
    expect(obj(d['extraction'])['state']).toBe('none'); // К7 "none"
  });

  test('К7: a document with one blocking finding', async () => {
    const d = await getDocument('blockingFinding');
    expect(obj(d['findingCounts'])['blocking']).toBe(1); // К7 "с една блокираща находка"
  });

  test('К7: a document in a locked month, without edit, confirm and void', async () => {
    const d = await getDocument('lockedPeriod');
    const period = obj(d['period']);
    expect(period['accountingLocked'] === true || period['vatLocked'] === true).toBe(true); // К7 "в заключен месец"
    const actions = arr(d['allowedActions']);
    for (const a of ['edit', 'confirm', 'void']) expect(actions).not.toContain(a); // К7
  });

  test.each([
    ['posted', 'posted'], // К7 „Осчетоводен“
    ['exported', 'exported'], // К7 „Експортиран“
    ['voided', 'void'], // К7 „Анулиран“
  ] as const)('К7: the document %s has the status %s', async (c, status) => {
    expect((await getDocument(c))['status']).toBe(status);
  });

  test('К7: „Анулиран“ has its reason', async () => {
    const reason = (await getDocument('voided'))['voidReason'];
    expect(typeof reason === 'string' && reason.trim() !== '', `voidReason ${JSON.stringify(reason)}`).toBe(true); // К7 "с причина"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К8

describe('К8: the conflict and the blocking finding', () => {
  test('К8: PATCH of the conflict document answers 409 VERSION_CONFLICT with current, changedBy „Георги Тестов“ and changedAt', async () => {
    const before = await getDocument('versionConflict');
    const { status, body } = await callMock('PATCH', docPath(mockId('versionConflict')), {
      version: before['version'],
      number: '0000004513',
    });
    expect(status).toBe(409); // К8
    const error = obj(obj(body)['error']);
    expect(error['code']).toBe('VERSION_CONFLICT'); // К8
    expect(error['message']).toBe('Документът е променен от друг'); // "Грешките"
    const details = obj(error['details']);
    expect(nameOf(details['changedBy'])).toBe('Георги Тестов'); // К8
    expect(String(details['changedAt'])).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/); // К8; ADR-002 §8
    expect(responseIssues(route('get'), 200, details['current'])).toEqual([]); // К8 "details.current": the Document
    expect(responseIssues(route('patch'), status, body)).toEqual([]); // a declared error
  });

  test('К8: confirm of the document with a blocking finding answers 422 DOCUMENT_HAS_BLOCKING_FINDING', async () => {
    const before = await getDocument('blockingFinding');
    const { status, body } = await callMock(
      'POST',
      `${docPath(mockId('blockingFinding'))}/confirm`,
      { version: before['version'] },
      { 'Idempotency-Key': 'intent-k8-blocking-0001' },
    );
    expect(status).toBe(422); // К8
    expect(obj(body)).toMatchObject({
      error: {
        code: 'DOCUMENT_HAS_BLOCKING_FINDING', // К8
        message: 'Документът има блокираща находка. Поправи я или я отхвърли с причина.', // "Грешките"
      },
    });
    expect(responseIssues(route('confirm'), status, body)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К9

describe('К9: the mock of /categories', () => {
  async function categories(group: string): Promise<Json[]> {
    const { status, body } = await callMock('GET', `/companies/${COMPANY_ID}/categories?group=${group}`);
    expect(status).toBe(200);
    expect(responseIssues(route('categories'), status, body)).toEqual([]); // К11
    return arr(obj(body)['items']).map(obj);
  }
  const codeTitle = (c: Json) => ({ code: c['code'], title: c['title'], group: c['group'] });

  test('К9: expenses have 8, 15, 9 and 3', async () => {
    const items = (await categories('expense')).map(codeTitle);
    expect(items).toEqual(
      expect.arrayContaining([
        { code: '8', title: 'Телефон и интернет', group: 'expense' }, // К9
        { code: '15', title: 'Гориво и паркинг', group: 'expense' }, // К9
        { code: '9', title: 'Софтуер и абонаменти', group: 'expense' }, // К9
        { code: '3', title: 'Материали и консумативи', group: 'expense' }, // К9
      ]),
    );
  });

  test('К9: incomes have П2 Продажба на услуги', async () => {
    const items = (await categories('income')).map(codeTitle);
    expect(items).toContainEqual({ code: 'П2', title: 'Продажба на услуги', group: 'income' }); // К9
  });

  test('К9: movements have Д7 Плащане към НАП', async () => {
    const items = (await categories('movement')).map(codeTitle);
    expect(items).toContainEqual({ code: 'Д7', title: 'Плащане към НАП', group: 'movement' }); // К9
  });

  test('К9: a group answers only its own categories', async () => {
    for (const group of ['expense', 'income', 'movement']) {
      const groups = new Set((await categories(group)).map((c) => c['group']));
      expect([...groups], group).toEqual([group]); // "GET /categories?group="
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К10

describe('К10: /next for the last document by the filter', () => {
  test('К10: following /next?status=review&step=next from „За преглед“ ends with { "nextDocumentId": null }', async () => {
    const seen = new Set<string>();
    let id = mockId('reviewDone');
    for (let hop = 0; hop < 50; hop += 1) {
      seen.add(id);
      const { status, body } = await callMock('GET', `${docPath(id)}/next?status=review&step=next`);
      expect(status).toBe(200);
      expect(responseIssues(route('next'), status, body)).toEqual([]); // К11
      const next = obj(body)['nextDocumentId'];
      if (next === null) {
        expect(body).toEqual({ nextDocumentId: null }); // К10
        return;
      }
      if (typeof next !== 'string') throw new Error(`nextDocumentId ${JSON.stringify(next)}`);
      expect(seen.has(next), `the queue loops back to ${next}`).toBe(false);
      const { body: nextDoc } = await callMock('GET', docPath(next));
      expect(obj(nextDoc)['status'], `the next of ${id}`).toBe('review'); // "по същия филтър"
      id = next;
    }
    throw new Error('К10: /next never answered { nextDocumentId: null }');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К11

describe('К11: the resources and the data of the mocks', () => {
  test('К11: document and categories are resources of handlers.ts and of mocks/enabled.ts', () => {
    expect(Object.keys(handlersByResource)).toEqual(expect.arrayContaining(['document', 'categories'])); // К11
    expect([...enabledResources]).toEqual(expect.arrayContaining(['document', 'categories'])); // К11
  });

  test('К11: every mock document passes the Document schema', async () => {
    for (const c of CASES) await getDocument(c); // К11 "всеки подменен отговор мине през zod схемата си"
  });

  test('К11: an unknown document answers 404 DOCUMENT_NOT_FOUND „Документът не е намерен“', async () => {
    const { status, body } = await callMock('GET', docPath(UNKNOWN_DOCUMENT_ID));
    expect(status).toBe(404); // "Грешките": "404 DOCUMENT_NOT_FOUND (нов)"
    expect(obj(body)).toMatchObject({ error: { code: 'DOCUMENT_NOT_FOUND', message: 'Документът не е намерен' } });
    expect(responseIssues(route('get'), status, body)).toEqual([]);
  });

  test('К11: the counterparties are made up: EIK and VAT number of the series 999…', async () => {
    // К11 "Данните са само измислени: „Примерна Фирма ЕООД“ (ЕИК 999000113) и доставчиците от примерните файлове";
    // fixtures/etalons/README.md: the made-up identifiers are "от поредицата 99900...".
    for (const c of CASES) {
      const cp = obj((await getDocument(c))['counterparty']);
      if (cp['eik'] !== null) expect(String(cp['eik']), `${c}: eik`).toMatch(/^999\d+$/);
      if (cp['vatNumber'] !== null) expect(String(cp['vatNumber']), `${c}: vatNumber`).toMatch(/^[A-Z]{2}999\d+$/);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The answers of confirm and void (the table of the routes). They change the state of the mock, so they run last.

describe('Маршрути: confirm and void in the mock', () => {
  test('confirm of a document for review answers 200 with the status ready', async () => {
    const before = await getDocument('reviewOff');
    const { status, body } = await callMock(
      'POST',
      `${docPath(mockId('reviewOff'))}/confirm`,
      { version: before['version'] },
      { 'Idempotency-Key': 'intent-confirm-0001' },
    );
    expect(status).toBe(200); // "200 Document със статус ready"
    expect(obj(body)['status']).toBe('ready');
    expect(responseIssues(route('confirm'), status, body)).toEqual([]);
  });

  test('void with a reason answers 200 with the status void and the reason', async () => {
    const before = await getDocument('reviewFailed');
    const { status, body } = await callMock(
      'POST',
      `${docPath(mockId('reviewFailed'))}/void`,
      { version: before['version'], reason: 'Качен по грешка' },
      { 'Idempotency-Key': 'intent-void-0001' },
    );
    expect(status).toBe(200); // "200 Document със статус void"
    expect(obj(body)).toMatchObject({ status: 'void', voidReason: 'Качен по грешка' }); // "voidReason | Пример"
    expect(responseIssues(route('void'), status, body)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К2: a function and a hook for each route; the keys start with ["company", companyId, "documents"] (categories:
// ["company", companyId, "categories"]).

const upper = (name: string) => `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
const exported = (name: string): unknown => Object.entries(generated).find(([n]) => n === name)?.[1];

describe('К2: the generated client', () => {
  test.each(Object.keys(ROUTES) as RouteKey[])('К2: the route %s has a function and a hook', (key) => {
    const r = route(key);
    expect(typeof exported(r.name), `generated/ has no function ${r.name}`).toBe('function'); // К2
    expect(typeof exported(`use${upper(r.name)}`), `generated/ has no hook use${upper(r.name)}`).toBe('function'); // К2
  });

  test.each([
    ['get', 'documents', undefined],
    ['next', 'documents', { status: 'review', step: 'next' }],
    ['categories', 'categories', { group: 'expense' }],
  ] as const)('К2: the key of %s starts with ["company", companyId, "%s"]', (key, resource, query) => {
    const r = route(key);
    const fnName = `get${upper(r.name)}QueryKey`;
    const fn = exported(fnName);
    if (typeof fn !== 'function') throw new Error(`generated/ has no key function ${fnName} for ${r.path}`);
    const pathArgs = [...r.path.matchAll(/\{(\w+)\}/g)].map((m) => (m[1] === 'companyId' ? COMPANY_ID : UNKNOWN_DOCUMENT_ID));
    const queryKey: unknown = Reflect.apply(fn, undefined, query === undefined ? pathArgs : [...pathArgs, query]);
    expect(Array.isArray(queryKey) ? queryKey.slice(0, 3) : queryKey).toEqual(['company', COMPANY_ID, resource]); // К2
  });
});
