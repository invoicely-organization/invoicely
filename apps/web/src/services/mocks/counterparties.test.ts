// INV-132 К8, К9, К10: the MSW mocks of the counterparties answer the data of the Agent notes and pass the schemas of
// their routes. К1: the query keys of the generated hooks (at the end). The mock of GET /registry/eik/{eik} answers the
// ЕИК of the same data, so that INV-138 builds the form against it.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - The mocks of the counterparties (mocks/counterparties.ts, the task's path) and of GET /registry/eik/{eik} are in
//   `handlers` (handlers.ts, the common list) and answer the address of the api (apiBaseUrl of apps/web/src/config.ts,
//   any origin, or `*`).
// - The routes are found in the registry `routes` of @invoicely/shared by method and path without /api/v1.
// - A counterparty in the answer has the fields of "Полетата" plus id, idType, lastViesCheck and version.
import { getResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { responseIssues, routes, type ApiRoute } from '@invoicely/shared';
import { apiBaseUrl } from '../../config';
import * as generated from '../generated';
import { handlers } from './handlers';

// A made-up company (UUID v7, ADR-002 §8).
const COMPANY_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d';
// A made-up Idempotency-Key (ADR-002 §8; a UUID the web sends with every creation).
const REQUEST_INTENT = '0193d4f1-2b3c-7d4e-8f5a-6b7c8d9e0f1b'; // gitleaks:allow

const LIST = '/companies/{companyId}/counterparties';
const ONE = /^\/companies\/\{companyId\}\/counterparties\/\{\w+\}$/;
const VIES_CHECK = /^\/companies\/\{companyId\}\/counterparties\/\{\w+\}\/vies-check$/;
const REGISTRY_EIK = '/registry/eik/{eik}';

function registryRoute(method: ApiRoute['method'], path: string | RegExp): ApiRoute {
  const found = routes.find((r) => r.method === method && (typeof path === 'string' ? r.path === path : path.test(r.path)));
  if (found === undefined) throw new Error(`no ${method} ${String(path)} in the registry`);
  return found;
}

async function callMock(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const url = new URL(`/api/v1${path}`, apiBaseUrl).href;
  const init: RequestInit =
    method === 'GET'
      ? { method }
      : {
          method,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          headers: { 'content-type': 'application/json', 'Idempotency-Key': REQUEST_INTENT },
        };
  const res = await getResponse([...handlers], new Request(url, init));
  if (res === undefined) throw new Error(`no mock answers ${method} ${url}`);
  const text = await res.text();
  return { status: res.status, body: text === '' ? undefined : JSON.parse(text) };
}

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`not an object: ${JSON.stringify(value)}`);
  return { ...value };
}

function itemsOf(body: unknown): Record<string, unknown>[] {
  const items = record(body)['items'];
  if (!Array.isArray(items)) throw new Error(`the answer has no items: ${JSON.stringify(body)}`);
  return items.map(record);
}

const listUrl = (q?: string) => `/companies/${COMPANY_ID}/counterparties${q === undefined ? '' : `?${new URLSearchParams({ q }).toString()}`}`;

// The id of a counterparty of the mock by its name (the mock keeps no state; the ids are its own).
async function idOf(name: string): Promise<string> {
  const found = itemsOf((await callMock('GET', listUrl())).body).find((c) => c['name'] === name);
  if (found === undefined || typeof found['id'] !== 'string') throw new Error(`no counterparty ${name} in the mock`);
  return found['id'];
}

// ---------------------------------------------------------------------------------------------------------------
// К8

describe('К8: the mock of GET /counterparties', () => {
  test('К8: answers the four counterparties of the Agent notes, by name', async () => {
    const { status, body } = await callMock('GET', listUrl());
    expect(status).toBe(200);
    const items = itemsOf(body);
    expect(items.map((c) => c['name'])).toEqual(['Иван Тестов', 'Клиент Две ЕООД', 'Клиент Едно ООД', 'Kunde GmbH']); // К8; INV-143 К6 "кирилицата, после латиницата"
    expect(record(body)['nextCursor']).toBeNull();
    expect(responseIssues(registryRoute('GET', LIST), status, body)).toEqual([]); // К8 "минава през схемата си"
  });

  test('К8: the data of each counterparty are those of the Agent notes', async () => {
    const byName = new Map(itemsOf((await callMock('GET', listUrl())).body).map((c) => [c['name'], c]));
    expect(byName.get('Клиент Едно ООД')).toMatchObject({
      type: 'bg_company',
      idType: 10,
      eik: '999000113',
      vatNumber: 'BG999000113',
      country: 'BG',
      street: 'ул. Тестова',
      streetNumber: '5',
      city: 'София',
      postalCode: '1000',
      ibans: ['BG75FINV91501012345678'],
    });
    expect(byName.get('Клиент Две ЕООД')).toMatchObject({
      type: 'bg_company',
      idType: 10,
      eik: '999000120',
      vatNumber: null,
      street: null,
      city: null,
      postalCode: null,
    }); // "без ДДС номер и адрес"
    expect(byName.get('Kunde GmbH')).toMatchObject({
      type: 'eu_company',
      idType: 11,
      eik: null,
      vatNumber: 'DE999000138',
      country: 'DE',
      street: 'Teststraße',
      streetNumber: '1',
      city: 'Berlin',
      postalCode: '10115',
    });
    expect(byName.get('Иван Тестов')).toMatchObject({
      type: 'person',
      idType: 15,
      eik: null,
      vatNumber: null,
      country: 'BG',
      street: 'ул. Тестова',
      streetNumber: '9',
      city: 'Пловдив',
      postalCode: '4000',
    });
  });

  test('К8: ?q=клиент answers the two with "Клиент" in the name', async () => {
    const { status, body } = await callMock('GET', listUrl('клиент'));
    expect(status).toBe(200);
    expect(itemsOf(body).map((c) => c['name'])).toEqual(['Клиент Две ЕООД', 'Клиент Едно ООД']); // К8
    expect(responseIssues(registryRoute('GET', LIST), status, body)).toEqual([]); // К8
  });

  test('К8: q searches the ЕИК and the VAT number too, without regard to capitals', async () => {
    const names = async (q: string) => itemsOf((await callMock('GET', listUrl(q))).body).map((c) => c['name']);
    expect(await names('999000113')).toEqual(['Клиент Едно ООД']); // "q търси в името, ЕИК и ДДС номера"
    expect(await names('de999')).toEqual(['Kunde GmbH']); // "без значение главни или малки букви"; INV-143 К6
    expect(await names('КЛИЕНТ ЕДНО')).toEqual(['Клиент Едно ООД']);
    expect(await names('няма такъв')).toEqual([]);
  });

  test('q in Cyrillic finds a Latin name by its transliteration ("кун" is "kun")', async () => {
    // INV-138 К13: „кун“ shows „Kunde GmbH · DE999000138“; Закон за транслитерацията чл. 4: к k, у u, н n.
    expect(itemsOf((await callMock('GET', listUrl('кун'))).body).map((c) => c['name'])).toEqual(['Kunde GmbH']);
  });
});

describe('К8: every answer of the mocks of the counterparties passes its schema', () => {
  test('К8: GET /counterparties/{id} of each counterparty and of an unknown id', async () => {
    const one = registryRoute('GET', ONE);
    for (const item of itemsOf((await callMock('GET', listUrl())).body)) {
      const { status, body } = await callMock('GET', `/companies/${COMPANY_ID}/counterparties/${String(item['id'])}`);
      expect(status).toBe(200);
      expect(body).toEqual(item);
      expect(responseIssues(one, status, body)).toEqual([]); // К8
    }
    const missing = await callMock('GET', `/companies/${COMPANY_ID}/counterparties/0193d132-00ff-7a00-8000-0000000000aa`);
    expect(missing.status).toBe(404); // "Маршрути": GET /counterparties/{id} 404
    expect(responseIssues(one, missing.status, missing.body)).toEqual([]);
  });

  test('К8: PATCH with a new city and the version answers the counterparty with the next version', async () => {
    const id = await idOf('Клиент Едно ООД');
    const { status, body } = await callMock('PATCH', `/companies/${COMPANY_ID}/counterparties/${id}`, {
      version: 1,
      city: 'Пловдив',
      postalCode: '4000',
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({ name: 'Клиент Едно ООД', city: 'Пловдив', postalCode: '4000', version: 2 });
    expect(responseIssues(registryRoute('PATCH', ONE), status, body)).toEqual([]); // К8
  });

  test('К8: PATCH with an old version answers 409 VERSION_CONFLICT with the record, who and when', async () => {
    const id = await idOf('Клиент Едно ООД');
    const { status, body } = await callMock('PATCH', `/companies/${COMPANY_ID}/counterparties/${id}`, {
      version: 7,
      city: 'Пловдив',
    });
    expect(status).toBe(409);
    const error = record(record(body)['error']);
    expect(error['code']).toBe('VERSION_CONFLICT'); // "Маршрути": 409 VERSION_CONFLICT
    const details = record(error['details']);
    expect(record(details['current'])).toMatchObject({ id, city: 'София', version: 1 }); // ADR-002 §8 "details.current"
    expect(record(details['changedBy'])['name']).toBe('Мария Тестова'); // ADR-001 §11 "кой"; INV-138 К11
    expect(details['changedAt']).toBe('2026-12-01T12:05:00Z'); // "и кога": 14:05 in Sofia
    expect(responseIssues(registryRoute('PATCH', ONE), status, body)).toEqual([]);
  });

  test('К8: PATCH that gives the ЕИК of another counterparty answers 409 COUNTERPARTY_EXISTS', async () => {
    const id = await idOf('Клиент Две ЕООД');
    const { status, body } = await callMock('PATCH', `/companies/${COMPANY_ID}/counterparties/${id}`, {
      version: 1,
      eik: '999000113',
    });
    expect(status).toBe(409); // "Маршрути": PATCH 409 COUNTERPARTY_EXISTS
    expect(record(record(body)['error'])['code']).toBe('COUNTERPARTY_EXISTS');
    expect(record(record(record(body)['error'])['details'])['existingId']).toBe(await idOf('Клиент Едно ООД'));
  });

  test('К8: PATCH checks the rules on the counterparty after the change: a person gets no VAT number', async () => {
    const id = await idOf('Иван Тестов');
    const { status, body } = await callMock('PATCH', `/companies/${COMPANY_ID}/counterparties/${id}`, {
      version: 1,
      vatNumber: 'BG999000113',
    });
    expect(status).toBe(400);
    const fields = record(record(record(body)['error'])['details'])['fields'];
    expect(Array.isArray(fields) ? fields.map((f) => record(f)['path']) : []).toContain('vatNumber'); // К5 through PATCH
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К9

describe('К9: the mock of POST /counterparties', () => {
  const NEW = { type: 'bg_company', name: 'Клиент Три ЕООД', eik: '999000145' };

  test('К9: ЕИК 999000113 answers 409 COUNTERPARTY_EXISTS with details.existingId', async () => {
    const { status, body } = await callMock('POST', `/companies/${COMPANY_ID}/counterparties`, {
      ...NEW,
      name: 'Клиент Едно ООД',
      eik: '999000113',
    });
    expect(status).toBe(409); // К9
    const error = record(record(body)['error']);
    expect(error['code']).toBe('COUNTERPARTY_EXISTS'); // К9
    expect(error['message']).toBe('Контрагентът вече съществува'); // "Текстовете на грешките"
    expect(record(error['details'])['existingId']).toBe(await idOf('Клиент Едно ООД')); // К9 "с details.existingId"
    expect(responseIssues(registryRoute('POST', LIST), status, body)).toEqual([]);
  });

  test('К9: another valid ЕИК answers 201 with the new counterparty', async () => {
    const { status, body } = await callMock('POST', `/companies/${COMPANY_ID}/counterparties`, {
      ...NEW,
      ibans: ['bg75 finv 9150 1012 3456 78'],
    });
    expect(status).toBe(201); // К9
    expect(body).toMatchObject({
      type: 'bg_company',
      idType: 10,
      name: 'Клиент Три ЕООД',
      eik: '999000145',
      country: 'BG',
      ibans: ['BG75FINV91501012345678'],
      lastViesCheck: null,
      version: 1,
    }); // К9 "с новия контрагент"
    expect(responseIssues(registryRoute('POST', LIST), status, body)).toEqual([]);
  });

  test('К9: the VAT number of another counterparty answers 409 COUNTERPARTY_EXISTS', async () => {
    const { status, body } = await callMock('POST', `/companies/${COMPANY_ID}/counterparties`, {
      type: 'eu_company',
      name: 'Kunde Zwei GmbH',
      country: 'DE',
      vatNumber: 'de 999000138',
    });
    expect(status).toBe(409); // "ДДС номер ... един път във фирмата"
    expect(record(record(record(body)['error'])['details'])['existingId']).toBe(await idOf('Kunde GmbH'));
  });

  test('К9: ЕИК 999000114 answers 400 with "Невалиден ЕИК" on eik; without Idempotency-Key 400', async () => {
    const { status, body } = await callMock('POST', `/companies/${COMPANY_ID}/counterparties`, { ...NEW, eik: '999000114' });
    expect(status).toBe(400);
    const error = record(record(body)['error']);
    expect(error['code']).toBe('VALIDATION_FAILED');
    expect(record(error['details'])['fields']).toContainEqual(expect.objectContaining({ path: 'eik', message: 'Невалиден ЕИК' })); // К2
    expect(responseIssues(registryRoute('POST', LIST), status, body)).toEqual([]);

    const url = new URL(`/api/v1/companies/${COMPANY_ID}/counterparties`, apiBaseUrl).href;
    const res = await getResponse(
      [...handlers],
      new Request(url, { method: 'POST', body: JSON.stringify(NEW), headers: { 'content-type': 'application/json' } }),
    );
    expect(res?.status).toBe(400); // ADR-002 §8: IDEMPOTENCY_KEY_REQUIRED
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К10

describe('К10: the mock of POST /counterparties/{id}/vies-check', () => {
  const checkUrl = (id: string) => `/companies/${COMPANY_ID}/counterparties/${id}/vies-check`;

  test('К10: Kunde GmbH with DE999000138 answers valid: true and returnedName "Kunde GmbH"', async () => {
    const { status, body } = await callMock('POST', checkUrl(await idOf('Kunde GmbH')));
    expect(status).toBe(201);
    expect(body).toEqual({
      valid: true,
      checkedAt: '2026-12-01T08:05:00Z',
      vatNumber: 'DE999000138',
      returnedName: 'Kunde GmbH',
    }); // К10; INV-138 К10 "01.12.2026, 10:05"
    expect(responseIssues(registryRoute('POST', VIES_CHECK), status, body)).toEqual([]); // К8
  });

  test('К10: a counterparty without a VAT number answers 422 VAT_NUMBER_MISSING', async () => {
    const { status, body } = await callMock('POST', checkUrl(await idOf('Клиент Две ЕООД')));
    expect(status).toBe(422); // К10
    const error = record(record(body)['error']);
    expect(error['code']).toBe('VAT_NUMBER_MISSING'); // К10
    expect(error['message']).toBe('Контрагентът няма ДДС номер'); // "Текстовете на грешките"
    expect(responseIssues(registryRoute('POST', VIES_CHECK), status, body)).toEqual([]); // К8
  });
});

// ---------------------------------------------------------------------------------------------------------------
// GET /registry/eik/{eik}: the answers of INV-82 for the ЕИК of the data (INV-138 К4).

describe('The mock of GET /registry/eik/{eik}', () => {
  const lookup = (eik: string) => callMock('GET', `/registry/eik/${eik}`);

  test('999000113 is found in VIES: Клиент Едно ООД with its address and BG999000113', async () => {
    const { status, body } = await lookup('999000113');
    expect(status).toBe(200);
    expect(body).toEqual({
      eik: '999000113',
      valid: true,
      vatNumber: 'BG999000113',
      vies: { status: 'found', name: 'Клиент Едно ООД', address: 'ул. Тестова  №5 ет.2 обл.СОФИЯ, гр.СОФИЯ 1000' },
    }); // INV-138 К4; M2 S-30 step 3
    expect(responseIssues(registryRoute('GET', REGISTRY_EIK), status, body)).toEqual([]);
  });

  test('999000145 has no data in VIES; 999000161 is VIES that does not answer; 999000114 is a wrong ЕИК', async () => {
    expect((await lookup('999000145')).body).toEqual({ eik: '999000145', valid: true, vatNumber: null, vies: { status: 'not_found' } }); // M2 S-30 step 6
    expect((await lookup('999000161')).body).toEqual({ eik: '999000161', valid: true, vatNumber: null, vies: { status: 'unavailable' } }); // INV-138 К4
    expect((await lookup('999000114')).body).toEqual({ eik: '999000114', valid: false, vatNumber: null, vies: null }); // INV-82
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К1: the query key of the generated read hooks starts with ["company", companyId, "counterparties"] (README "Договор";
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

describe('К1: the query keys of the generated hooks of the counterparties', () => {
  test('К1: GET /counterparties', () => {
    const key = keyOf(registryRoute('GET', LIST), [COMPANY_ID, { q: 'клиент' }]);
    expect(prefix(key, 3)).toEqual(['company', COMPANY_ID, 'counterparties']); // К1; README "Договор"
  });

  test('К1: GET /counterparties/{id}', () => {
    const id = '0193d132-0001-7a00-8000-000000000001';
    const key = keyOf(registryRoute('GET', ONE), [COMPANY_ID, id]);
    expect(prefix(key, 4)).toEqual(['company', COMPANY_ID, 'counterparties', id]); // К1
  });

  test('К1: GET /registry/eik/{eik}', () => {
    const key = keyOf(registryRoute('GET', REGISTRY_EIK), ['999000113']);
    expect(key).toEqual(['registry', 'eik', '999000113']); // К1 "за да има hook за него"
  });
});
