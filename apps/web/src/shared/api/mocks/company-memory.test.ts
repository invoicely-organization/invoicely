// INV-135 "Памет по доставчик: договор": the MSW mocks of the company memory (К2, К5–К7, К9), the document "копие от
// Телеком" in mocks/document.ts (К8) and the generated client (К3). The registry and the CompanyMemory schema are tested
// in packages/shared/src/api/company-memory.test.ts.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - The mocks of the memory are in mocks/company-memory.ts (the task names it). Its handlers are in `handlers`
//   (handlers.ts) under the resource name `company-memory` of `handlersByResource`, and answer the address of the api
//   for any companyId.
// - The same file exports `companyMemoryEmptyHandlers`: MSW handlers for GET /company-memory that answer the list
//   without rows (К5 "Има и подменен отговор без редове"), for a test to put in front with `server.use(...)`.
// - mocks/document.ts exports in `documentMockIds` the key `telekomCopy`: the id of the document "копие от Телеком"
//   (К8). "Първия документ от Телеком" is `documentMockIds.reviewDone`, the Телеком document of INV-116 К7.
// - DELETE changes the state of the mock (the next read is without the row), so the К7 tests run last in this file.
// - The query keys come from the generated `get<Name>QueryKey(companyId, query?)` (Orval, operationId = `name` of the
//   route), as in the tests of INV-116.
import { getResponse, type HttpHandler } from 'msw';
import { describe, expect, test } from 'vitest';
import { responseIssues, routes, type ApiRoute } from '@invoicely/shared';
import { apiBaseUrl } from '../../../config';
import * as generated from '../generated';
import { enabledResources } from './enabled';
import { handlers, handlersByResource } from './handlers';

// ---------------------------------------------------------------------------------------------------------------
// The routes, by method and path without /api/v1 (the name of the memory parameter is free).

const MEMORY = String.raw`/companies/\{companyId\}/company-memory`;
const ROUTES = {
  list: { method: 'GET', path: new RegExp(`^${MEMORY}$`) },
  forget: { method: 'DELETE', path: new RegExp(`^${MEMORY}/\\{\\w+\\}$`) },
  getDocument: { method: 'GET', path: /^\/companies\/\{companyId\}\/documents\/\{\w+\}$/ },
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
const COMPANY_ID = '0193f3c4-5d6e-7f80-9a1b-2c3d4e5f6a71';
const UNKNOWN_MEMORY_ID = '0193f3c4-5d6e-7f80-9a1b-2c3d4e5f6a72';

// ---------------------------------------------------------------------------------------------------------------
// The exports of the mock files, read without naming a missing export at compile time.

const memoryModules: Record<string, unknown> = import.meta.glob(['./company-memory.ts'], { eager: true });
const documentModules: Record<string, unknown> = import.meta.glob(['./document.ts'], { eager: true });

function exportOf(modules: Record<string, unknown>, name: string): unknown {
  for (const mod of Object.values(modules)) {
    if (mod !== null && typeof mod === 'object' && name in mod) return Reflect.get(mod, name);
  }
  return undefined;
}

function emptyHandlers(): HttpHandler[] {
  const value = exportOf(memoryModules, 'companyMemoryEmptyHandlers');
  if (!Array.isArray(value)) throw new Error('no companyMemoryEmptyHandlers in mocks/company-memory.ts');
  return value.filter((h): h is HttpHandler => h !== null && typeof h === 'object');
}

function documentMockId(key: string): string {
  const ids = exportOf(documentModules, 'documentMockIds');
  const id: unknown = ids !== null && typeof ids === 'object' && key in ids ? Reflect.get(ids, key) : undefined;
  if (typeof id !== 'string') throw new Error(`no documentMockIds.${key} in mocks/document.ts`);
  return id;
}

// ---------------------------------------------------------------------------------------------------------------
// Calling the mocks.

type Json = Record<string, unknown>;
const isJson = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
const obj = (v: unknown): Json => (isJson(v) ? v : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

async function callMock(
  method: 'GET' | 'DELETE',
  path: string,
  using: readonly HttpHandler[] = handlers,
): Promise<{ status: number; body: unknown }> {
  const url = new URL(`/api/v1${path}`, apiBaseUrl).href;
  const res = await getResponse([...using], new Request(url, { method }));
  if (res === undefined) throw new Error(`no mock answers ${method} ${url}`);
  const text = await res.text();
  return { status: res.status, body: text === '' ? undefined : JSON.parse(text) };
}

const memoryPath = (query = '') => `/companies/${COMPANY_ID}/company-memory${query}`;

async function listMemory(query = '', using: readonly HttpHandler[] = handlers): Promise<Json[]> {
  const { status, body } = await callMock('GET', memoryPath(query), using);
  expect(status, `GET /company-memory${query}`).toBe(200); // "200 { items: CompanyMemory[], nextCursor }"
  expect(responseIssues(route('list'), status, body)).toEqual([]); // К9 "минава през zod схемата си"
  return arr(obj(body)['items']).map(obj);
}

// The row as the criteria name it: counterparty, EIK, VAT number, category code and title.
const rowOf = (m: Json) => {
  const cp = obj(m['counterparty']);
  const cat = obj(m['category']);
  return { name: cp['name'], eik: cp['eik'], vatNumber: cp['vatNumber'], code: cat['code'], title: cat['title'] };
};

const memoryOf = async (name: string): Promise<Json> => {
  const found = (await listMemory()).find((m) => obj(m['counterparty'])['name'] === name);
  if (found === undefined) throw new Error(`no row of ${name} in the mock of /company-memory`);
  return found;
};

// ---------------------------------------------------------------------------------------------------------------
// К2

describe('К2: company-memory is a resource of the mocks', () => {
  test('К2: company-memory is in mocks/enabled.ts and in handlers.ts', () => {
    expect([...enabledResources]).toContain('company-memory'); // К2 "ресурсът company-memory е в списъка"
    expect(Object.keys(handlersByResource)).toContain('company-memory'); // К2 "с pnpm dev:mock" (handlers.ts)
  });

  test('К2: with the mocks of pnpm dev:mock, /company-memory answers the three rows of К5', async () => {
    expect(await listMemory()).toHaveLength(3); // К2 "връща трите реда от К5"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К5

describe('К5: the mock of /company-memory', () => {
  test('К5: three rows by name, Latin before Cyrillic, with their categories', async () => {
    const rows = (await listMemory()).map(rowOf);
    expect(rows.map((r) => r.name)).toEqual(['Software Test GmbH', 'Гориво Тест ООД', 'Телеком Тест ЕАД']); // К5 order
    expect(rows[0]).toMatchObject({ code: '9', title: 'Софтуер и абонаменти' }); // К5 "Software Test GmbH с 9 Софтуер и абонаменти"
    expect(rows[1]).toMatchObject({ code: '15', title: 'Гориво и паркинг' }); // К5 "Гориво Тест ООД с 15 Гориво и паркинг"
    expect(rows[2]).toMatchObject({ code: '8', title: 'Телефон и интернет' }); // К5 "Телеком Тест ЕАД с 8 Телефон и интернет"
  });

  test('К5: Software Test GmbH has no EIK and the VAT number DE999000111', async () => {
    expect(rowOf(await memoryOf('Software Test GmbH'))).toMatchObject({ eik: null, vatNumber: 'DE999000111' }); // К5
  });

  test('К5: Телеком Тест ЕАД has the EIK 999000214 and BG999000214', async () => {
    // "counterparty | Пример": Телеком Тест ЕАД, 999000214, BG999000214
    expect(rowOf(await memoryOf('Телеком Тест ЕАД'))).toMatchObject({ eik: '999000214', vatNumber: 'BG999000214' });
  });

  test('К5: the list fits on one page (nextCursor null)', async () => {
    const { body } = await callMock('GET', memoryPath());
    expect(obj(body)['nextCursor']).toBeNull(); // three rows, limit up to 100
  });

  test('К5: there is a mock answer without rows', async () => {
    const { status, body } = await callMock('GET', memoryPath(), [...emptyHandlers(), ...handlers]);
    expect(status).toBe(200);
    expect(body).toEqual({ items: [], nextCursor: null }); // К5 "подменен отговор без редове"
    expect(responseIssues(route('list'), status, body)).toEqual([]); // К9
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К6

describe('К6: the search of /company-memory', () => {
  test('К6: q=телеком gives only Телеком Тест ЕАД', async () => {
    const names = (await listMemory(`?q=${encodeURIComponent('телеком')}`)).map((m) => rowOf(m).name);
    expect(names).toEqual(['Телеком Тест ЕАД']); // К6
  });

  test('К6: q with the EIK 999000214 gives only Телеком Тест ЕАД', async () => {
    const names = (await listMemory('?q=999000214')).map((m) => rowOf(m).name);
    expect(names).toEqual(['Телеком Тест ЕАД']); // "q (част от името или ЕИК на контрагента)"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К8

describe('К8: the document "копие от Телеком" takes its category from the memory', () => {
  async function telekomCopy(): Promise<Json> {
    const { status, body } = await callMock('GET', `/companies/${COMPANY_ID}/documents/${documentMockId('telekomCopy')}`);
    expect(status).toBe(200); // "GET /documents/{id} | 200 Document" (INV-116)
    expect(responseIssues(route('getDocument'), status, body)).toEqual([]); // К8 "минава през схемата Document"
    return obj(body);
  }

  async function categoryById(id: unknown): Promise<Json | undefined> {
    const { status, body } = await callMock('GET', `/companies/${COMPANY_ID}/categories?group=expense`);
    expect(status).toBe(200);
    return arr(obj(body)['items']).map(obj).find((c) => c['id'] === id);
  }

  test('К8: the document passes the Document schema and is from Телеком Тест ЕАД', async () => {
    const d = await telekomCopy();
    expect(obj(d['counterparty'])['name']).toBe('Телеком Тест ЕАД'); // К8 "копие от Телеком"
    expect(arr(d['lines']).length).toBeGreaterThan(0);
  });

  test('К8: the category of its line is "8 Телефон и интернет"', async () => {
    const lines = arr((await telekomCopy())['lines']).map(obj);
    for (const line of lines) {
      const category = await categoryById(line['categoryId']);
      expect(category, `categoryId ${String(line['categoryId'])}`).toMatchObject({ code: '8', title: 'Телефон и интернет' }); // К8
    }
  });

  test('К8: the category of its line is from the memory, from the first document of Телеком', async () => {
    const lines = arr((await telekomCopy())['lines']).map(obj);
    for (const line of lines) {
      const source = obj(obj(line['fieldSources'])['categoryId']);
      expect(source['source']).toBe('memory'); // К8 "source: memory"
      // К8 "origin.kind: previous_document с id на първия документ от Телеком" (INV-116 К7: reviewDone is Телеком).
      expect(source['origin']).toEqual({ kind: 'previous_document', documentId: documentMockId('reviewDone') });
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К9

describe('К9: every mock answer passes its schema and the data are made up', () => {
  test('К9: the list, the empty list and the searches pass the schema of GET /company-memory', async () => {
    await listMemory(); // К9
    await listMemory('', [...emptyHandlers(), ...handlers]); // К9
    await listMemory(`?q=${encodeURIComponent('телеком')}`); // К9
  });

  test('К9: the counterparties are made up: EIK and VAT number of the series 999…', async () => {
    // К9 "Данните са само измислени"; fixtures/etalons/README.md: the made-up identifiers are "от поредицата 99900...".
    for (const m of await listMemory()) {
      const { name, eik, vatNumber } = rowOf(m);
      if (eik !== null) expect(String(eik), `${String(name)}: eik`).toMatch(/^999\d+$/);
      if (vatNumber !== null) expect(String(vatNumber), `${String(name)}: vatNumber`).toMatch(/^[A-Z]{2}999\d+$/);
    }
  });

  test('К9: the counterparty names are the test names of the task', async () => {
    for (const m of await listMemory()) expect(String(rowOf(m).name)).toMatch(/ Тест | Test /); // К5 names; К9 "измислени"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К3: a function and a hook for both routes; the keys start with ["company", companyId, "company-memory"].

const upper = (name: string) => `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
const exported = (name: string): unknown => Object.entries(generated).find(([n]) => n === name)?.[1];

describe('К3: the generated client', () => {
  test.each(['list', 'forget'] as const)('К3: the route %s has a function and a hook', (key) => {
    const r = route(key);
    expect(typeof exported(r.name), `generated/ has no function ${r.name}`).toBe('function'); // К3
    expect(typeof exported(`use${upper(r.name)}`), `generated/ has no hook use${upper(r.name)}`).toBe('function'); // К3
  });

  test.each([
    ['without a query', undefined],
    ['with q=телеком', { q: 'телеком' }],
  ] as const)('К3: the key of GET /company-memory %s starts with ["company", companyId, "company-memory"]', (_label, query) => {
    const r = route('list');
    const fnName = `get${upper(r.name)}QueryKey`;
    const fn = exported(fnName);
    if (typeof fn !== 'function') throw new Error(`generated/ has no key function ${fnName} for ${r.path}`);
    const queryKey: unknown = Reflect.apply(fn, undefined, query === undefined ? [COMPANY_ID] : [COMPANY_ID, query]);
    expect(Array.isArray(queryKey) ? queryKey.slice(0, 3) : queryKey).toEqual(['company', COMPANY_ID, 'company-memory']); // К3
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К7. DELETE changes the state of the mock, so these run last.

describe('К7: forgetting a memory in the mock', () => {
  // The id of the Телеком row, kept so the repeated DELETE can name it after the row is gone.
  let telekomId: string | undefined;

  async function telekomMemoryId(): Promise<string> {
    if (telekomId !== undefined) return telekomId;
    const id = (await memoryOf('Телеком Тест ЕАД'))['id'];
    if (typeof id !== 'string') throw new Error(`the id of Телеком Тест ЕАД is ${JSON.stringify(id)}`);
    telekomId = id;
    return id;
  }

  test('К7: an unknown id answers 404 MEMORY_NOT_FOUND "Няма такава запомнена категория"', async () => {
    const { status, body } = await callMock('DELETE', memoryPath(`/${UNKNOWN_MEMORY_ID}`));
    expect(status).toBe(404); // К7
    expect(obj(body)).toMatchObject({
      error: { code: 'MEMORY_NOT_FOUND', message: 'Няма такава запомнена категория' }, // "Грешки"
    });
    expect(responseIssues(route('forget'), status, body)).toEqual([]); // К9
  });

  test('К7: DELETE of Телеком Тест ЕАД answers 204 and the next read is without it', async () => {
    const { status, body } = await callMock('DELETE', memoryPath(`/${await telekomMemoryId()}`));
    expect(status).toBe(204); // К7
    expect(body).toBeUndefined(); // 204 has no body
    expect(responseIssues(route('forget'), status, body)).toEqual([]); // К9
    const names = (await listMemory()).map((m) => rowOf(m).name);
    expect(names).toEqual(['Software Test GmbH', 'Гориво Тест ООД']); // К7 "следващото четене е без него"
  });

  test('К7: a second DELETE of the forgotten Телеком memory answers 204 again', async () => {
    const id = await telekomMemoryId(); // the row is gone after the test before; its id was kept
    const again = await callMock('DELETE', memoryPath(`/${id}`));
    expect(again.status).toBe(204); // "Повторно DELETE на вече забравена памет връща 204"
    expect(responseIssues(route('forget'), again.status, again.body)).toEqual([]); // К9
  });
});
