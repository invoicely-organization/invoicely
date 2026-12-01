// INV-150 К7, К8, К9: the MSW mocks of the products answer the values of the task and pass the schemas of their routes.
// К1: the query key of the generated hooks of the products (at the end).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - The mocks of products (mocks/products.ts, the task's path) are in `handlers` (handlers.ts, the common list) and
//   answer the address of the api (apiBaseUrl of apps/web/src/config.ts, any origin, or `*`).
// - The routes are found in the registry `routes` of @invoicely/shared by method and path without /api/v1:
//   /companies/{companyId}/products and /companies/{companyId}/products/next-code.
// - A product in the answer has the fields of "Полетата" plus id and version: code, name, kind, unitCode, cn8Code,
//   defaultUnitPrice, isActive.
// - The mock data hold at least one stopped product (isActive false), so that "?active=true не връща спрените" (К7)
//   is checked against something.
import { getResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { responseIssues, routes, type ApiRoute } from '@invoicely/shared';
import { apiBaseUrl } from '../../../config';
import * as generated from '../generated';
import { handlers } from './handlers';

// A made-up company (UUID v7, ADR-002 §8).
const COMPANY_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d';
// A made-up Idempotency-Key (ADR-002 §8; a UUID the web sends with every creation).
const REQUEST_INTENT = '0193d4f1-2b3c-7d4e-8f5a-6b7c8d9e0f1a'; // gitleaks:allow

const LIST = '/companies/{companyId}/products';
const NEXT_CODE = '/companies/{companyId}/products/next-code';

function registryRoute(method: ApiRoute['method'], path: string): ApiRoute {
  const found = routes.find((r) => r.method === method && r.path === path);
  if (found === undefined) throw new Error(`no ${method} ${path} in the registry`);
  return found;
}

async function callMock(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const url = new URL(`/api/v1${path}`, apiBaseUrl).href;
  const init: RequestInit =
    body === undefined
      ? { method }
      : {
          method,
          body: JSON.stringify(body),
          headers: { 'content-type': 'application/json', 'Idempotency-Key': REQUEST_INTENT },
        };
  const res = await getResponse([...handlers], new Request(url, init));
  if (res === undefined) throw new Error(`no mock answers ${method} ${url}`);
  const text = await res.text();
  return { status: res.status, body: text === '' ? undefined : JSON.parse(text) };
}

function itemsOf(body: unknown): Record<string, unknown>[] {
  const items: unknown = body !== null && typeof body === 'object' && 'items' in body ? body.items : undefined;
  if (!Array.isArray(items)) throw new Error(`the answer has no items: ${JSON.stringify(body)}`);
  return items.filter((i): i is Record<string, unknown> => i !== null && typeof i === 'object');
}

// The fields of a product the criteria name.
function productOf(item: Record<string, unknown> | undefined) {
  if (item === undefined) return undefined;
  return {
    code: item['code'],
    name: item['name'],
    kind: item['kind'],
    unitCode: item['unitCode'],
    cn8Code: item['cn8Code'],
    defaultUnitPrice: item['defaultUnitPrice'],
  };
}

// К7: "1 · Консултантски услуги" (услуга, HUR, цена „100“); ADR-003 §5: a service has cn8Code 00000000.
const CONSULTING = {
  code: '1',
  name: 'Консултантски услуги',
  kind: 'service',
  unitCode: 'HUR',
  cn8Code: '00000000',
  defaultUnitPrice: '100',
};
// К7: "2 · Лаптоп" (стока, H87, КН 84713000, цена „1000“).
const LAPTOP = {
  code: '2',
  name: 'Лаптоп',
  kind: 'goods',
  unitCode: 'H87',
  cn8Code: '84713000',
  defaultUnitPrice: '1000',
};

const listUrl = (query = '') => `/companies/${COMPANY_ID}/products${query === '' ? '' : `?${query}`}`;

describe('К7: the mock of GET /products', () => {
  test('К7: answers "1 · Консултантски услуги" and "2 · Лаптоп", in the order of the code', async () => {
    const { status, body } = await callMock('GET', listUrl());
    expect(status).toBe(200);
    const items = itemsOf(body);
    expect(productOf(items.find((i) => i['code'] === '1'))).toEqual(CONSULTING); // К7
    expect(productOf(items.find((i) => i['code'] === '2'))).toEqual(LAPTOP); // К7
    const codes = items.map((i) => i['code']);
    expect(codes.indexOf('1')).toBeLessThan(codes.indexOf('2')); // "Маршрути": "списък по код"
    expect(responseIssues(registryRoute('GET', LIST), status, body)).toEqual([]); // К7 "минава през схемата си"
  });

  test('К7: ?q=лап answers only "Лаптоп"', async () => {
    const { status, body } = await callMock('GET', listUrl(new URLSearchParams({ q: 'лап' }).toString()));
    expect(status).toBe(200);
    expect(itemsOf(body).map(productOf)).toEqual([LAPTOP]); // К7 "?q=лап връща само „Лаптоп“"
    expect(responseIssues(registryRoute('GET', LIST), status, body)).toEqual([]); // К7
  });

  test('К7: ?active=true does not answer the stopped products', async () => {
    const all = itemsOf((await callMock('GET', listUrl())).body);
    const stopped = all.filter((i) => i['isActive'] === false).map((i) => i['code']);
    expect(stopped.length, 'the mock has no stopped product to leave out').toBeGreaterThan(0); // К7
    const { status, body } = await callMock('GET', listUrl('active=true'));
    expect(status).toBe(200);
    const items = itemsOf(body);
    expect(items.every((i) => i['isActive'] === true)).toBe(true); // К7 "не връща спрените"
    for (const code of stopped) expect(items.map((i) => i['code'])).not.toContain(code); // К7
    expect(responseIssues(registryRoute('GET', LIST), status, body)).toEqual([]); // К7
  });
});

describe('К8: the mock of POST /products', () => {
  test('К8: code "1" answers 409 PRODUCT_CODE_EXISTS "Вече има продукт с код 1"', async () => {
    const { status, body } = await callMock('POST', listUrl(), {
      code: '1',
      name: 'Консултантски услуги',
      kind: 'service',
      unitCode: 'HUR',
      defaultUnitPrice: '100',
    });
    expect(status).toBe(409); // К8
    expect(body).toMatchObject({ error: { code: 'PRODUCT_CODE_EXISTS', message: 'Вече има продукт с код 1' } }); // К8
    expect(responseIssues(registryRoute('POST', LIST), status, body)).toEqual([]); // the declared error of the route
  });

  test('К8: code "3" answers 201 with the product', async () => {
    const { status, body } = await callMock('POST', listUrl(), {
      code: '3',
      name: 'Счетоводно обслужване',
      kind: 'service',
      unitCode: 'MON',
      defaultUnitPrice: '250',
    });
    expect(status).toBe(201); // К8
    expect(body).toMatchObject({ code: '3' }); // К8
    expect(responseIssues(registryRoute('POST', LIST), status, body)).toEqual([]); // К7 "всеки отговор ... през схемата"
  });
});

describe('К9: the mock of GET /products/next-code', () => {
  test('К9: answers { "code": "3" }', async () => {
    const { status, body } = await callMock('GET', `/companies/${COMPANY_ID}/products/next-code`);
    expect(status).toBe(200);
    expect(body).toEqual({ code: '3' }); // К9
    expect(responseIssues(registryRoute('GET', NEXT_CODE), status, body)).toEqual([]); // К7 "всеки отговор ... през схемата"
  });
});

// "Полетата", `cn8Code`: "за услуга винаги 00000000 и не се въвежда". The body of PATCH may have no `kind`, so the
// mock checks against the stored product, as the api will.
describe('The mock of PATCH /products/{productId}: the code by the Combined Nomenclature of a service', () => {
  const SERVICE_URL = `/companies/${COMPANY_ID}/products/0193d150-0001-7a00-8000-000000000001`; // "1 · Консултантски услуги"

  test('a code other than "00000000" for a stored service, without kind in the body, answers 400 on cn8Code', async () => {
    const { status, body } = await callMock('PATCH', SERVICE_URL, { version: 1, cn8Code: '84713000' });
    expect(status).toBe(400);
    expect(body).toMatchObject({
      error: {
        code: 'VALIDATION_FAILED',
        details: { fields: [{ path: 'cn8Code', message: 'Услугата е с код по КН 00000000' }] },
      },
    });
  });

  test('a service that becomes goods without a new code has no code', async () => {
    const { status, body } = await callMock('PATCH', SERVICE_URL, { version: 1, kind: 'goods' });
    expect(status).toBe(200);
    expect(body).toMatchObject({ kind: 'goods', cn8Code: null, version: 2 });
  });

  test('a change of the name of a service keeps "00000000"', async () => {
    const { status, body } = await callMock('PATCH', SERVICE_URL, { version: 1, name: 'Консултации' });
    expect(status).toBe(200);
    expect(body).toMatchObject({ name: 'Консултации', kind: 'service', cn8Code: '00000000' });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К1: the query key of the generated read hooks starts with ["company", companyId, "products"] (README "Договор";
// ADR-001 §4). Orval names the key function of a route `get<Name>QueryKey` (operationId = the `name` of the route).

function keyOf(route: ApiRoute, args: unknown[]): unknown {
  const fnName = `get${route.name.charAt(0).toUpperCase()}${route.name.slice(1)}QueryKey`;
  const fn: unknown = Object.entries(generated).find(([name]) => name === fnName)?.[1];
  if (typeof fn !== 'function') throw new Error(`generated/ has no key function ${fnName} for ${route.path}`);
  return Reflect.apply(fn, undefined, args);
}

function prefix(key: unknown, n: number): unknown[] {
  if (!Array.isArray(key)) throw new Error(`the key is not an array: ${JSON.stringify(key)}`);
  return key.slice(0, n);
}

describe('К1: the query key of the generated hooks of the products', () => {
  test('К1: GET /products', () => {
    const key = keyOf(registryRoute('GET', LIST), [COMPANY_ID, { q: 'лап' }]);
    expect(prefix(key, 3)).toEqual(['company', COMPANY_ID, 'products']); // К1; README "Договор"
  });

  test('К1: GET /products/next-code', () => {
    const key = keyOf(registryRoute('GET', NEXT_CODE), [COMPANY_ID]);
    expect(prefix(key, 4)).toEqual(['company', COMPANY_ID, 'products', 'next-code']); // К1; README "Договор"
  });
});
