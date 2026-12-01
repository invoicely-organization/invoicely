// INV-160 К4, К5, К6: the MSW mocks of GET /sequences and PATCH /sequences/{kind} answer the values of the task and
// pass the schemas of their routes. К1: the query key of the generated GET hook (at the end). The registry and the
// schemas are tested in packages/shared/src/api/sequences.test.ts.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - The mocks are in `handlers` (handlers.ts, the common list), under the resource name `sequences` of
//   `handlersByResource`, and answer the address of the api (apiBaseUrl of apps/web/src/config.ts, any origin, or `*`).
// - The mock keeps the sequences per company in memory: a company it has not seen has no number set (К4), and a PATCH
//   changes what the next GET of the same company answers (К5). So every test here uses its own made-up company.
// - The answer of GET is `{ items, nextCursor }` (ADR-002 §8 "Списъци"); PATCH answers the one sequence.
// - The routes are found in the registry `routes` of @invoicely/shared by method and path without /api/v1.
import { getResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { responseIssues, routes, type ApiRoute } from '@invoicely/shared';
import { apiBaseUrl } from '../../../config';
import * as generated from '../generated';
import { handlers, handlersByResource } from './handlers';

const LIST_PATH = '/companies/{companyId}/sequences'; // "Маршрути": GET /sequences
const SET_START_PATH = '/companies/{companyId}/sequences/{kind}'; // "Маршрути": PATCH /sequences/{kind}

// Made-up companies (UUID v7, ADR-002 §8), one per test, so the state of one test does not leak into another.
const COMPANY_K4 = '0193d4f1-2b3c-7d4e-8f5a-6b7c8d9e0f11';
const COMPANY_K5 = '0193d4f1-2b3c-7d4e-8f5a-6b7c8d9e0f12';
const COMPANY_K5_GET = '0193d4f1-2b3c-7d4e-8f5a-6b7c8d9e0f13';
const COMPANY_K6 = '0193d4f1-2b3c-7d4e-8f5a-6b7c8d9e0f14';
const COMPANY_K1 = '0193d4f1-2b3c-7d4e-8f5a-6b7c8d9e0f15'; // gitleaks:allow (a made-up company, not a secret)

// "Текстовете на грешките", START_NUMBER_ALREADY_SET.
const ALREADY_SET_MESSAGE = 'Началният номер вече е зададен на 01.12.2026 и не се сменя';

// ADR-002 §8 "моменти в ISO с часова зона".
const ISO_MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function registryRoute(method: ApiRoute['method'], path: string): ApiRoute {
  const found = routes.find((r) => r.method === method && r.path === path);
  if (found === undefined) throw new Error(`no ${method} ${path} in the registry`);
  return found;
}

async function callMock(
  method: 'GET' | 'PATCH',
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const url = new URL(`/api/v1${path}`, apiBaseUrl).href;
  const init: RequestInit =
    body === undefined ? { method } : { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } };
  const res = await getResponse([...handlers], new Request(url, init));
  if (res === undefined) throw new Error(`no mock answers ${method} ${url}`);
  const text = await res.text();
  return { status: res.status, body: text === '' ? undefined : JSON.parse(text) };
}

type Sequence = Record<string, unknown>;

function isSequence(value: unknown): value is Sequence {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function itemsOf(body: unknown): Sequence[] {
  const items: unknown = body !== null && typeof body === 'object' && 'items' in body ? body.items : undefined;
  if (!Array.isArray(items)) throw new Error(`the answer has no items: ${JSON.stringify(body)}`);
  return items.filter((i): i is Sequence => i !== null && typeof i === 'object');
}

// The fields of "Поредицата в отговора" without `version` (its value is the mock's).
function fieldsOf(s: Sequence) {
  return {
    kind: s['kind'],
    startNumberSetAt: s['startNumberSetAt'],
    lastNumber: s['lastNumber'],
    nextNumber: s['nextNumber'],
    suggestedStartNumber: s['suggestedStartNumber'],
  };
}

// К4: a sequence of a company with no number set.
const unset = (kind: string) => ({
  kind,
  startNumberSetAt: null,
  lastNumber: null,
  nextNumber: null,
  suggestedStartNumber: '0000000001',
});

async function listSequences(companyId: string) {
  return callMock('GET', `/companies/${companyId}/sequences`);
}

function invoiceOf(body: unknown): Sequence {
  const invoice = itemsOf(body).find((s) => s['kind'] === 'invoice');
  if (invoice === undefined) throw new Error(`no invoice sequence in ${JSON.stringify(body)}`);
  return invoice;
}

// PATCH /sequences/invoice with "150" and the version the GET answered (ADR-002 §8 "Версия").
async function setInvoiceStart(companyId: string, startNumber: string) {
  const before = await listSequences(companyId);
  const version = invoiceOf(before.body)['version'];
  return callMock('PATCH', `/companies/${companyId}/sequences/invoice`, { startNumber, version });
}

describe('К4: the mock of GET /sequences for a company with no number set', () => {
  test('К4: answers the three sequences in the order invoice, protocol_117, sales_report, with nulls and "0000000001"', async () => {
    const { status, body } = await listSequences(COMPANY_K4);
    expect(status).toBe(200);
    // К4; "GET /sequences: трите поредици на фирмата, винаги в реда invoice, protocol_117, sales_report".
    expect(itemsOf(body).map(fieldsOf)).toEqual([unset('invoice'), unset('protocol_117'), unset('sales_report')]);
    for (const s of itemsOf(body)) expect(Number.isInteger(s['version']), `version of ${String(s['kind'])}`).toBe(true);
  });

  test('К4: the answer passes the schema of the route', async () => {
    const { status, body } = await listSequences(COMPANY_K4);
    expect(responseIssues(registryRoute('GET', LIST_PATH), status, body)).toEqual([]);
  });
});

describe('К5: the mock of PATCH /sequences/invoice with "150"', () => {
  test('К5: answers the sequence with startNumberSetAt, nextNumber "0000000150", lastNumber null and suggestedStartNumber null', async () => {
    const { status, body } = await setInvoiceStart(COMPANY_K5, '150'); // К5
    expect(status).toBe(200);
    expect(responseIssues(registryRoute('PATCH', SET_START_PATH), status, body)).toEqual([]);
    const s: Sequence = isSequence(body) ? body : {};
    expect(s['kind']).toBe('invoice'); // К5 "PATCH /sequences/invoice"
    expect(String(s['startNumberSetAt'])).toMatch(ISO_MOMENT); // К5 "с startNumberSetAt"
    expect(s['nextNumber']).toBe('0000000150'); // К5
    expect(s['lastNumber']).toBeNull(); // К5
    expect(s['suggestedStartNumber']).toBeNull(); // К5
  });

  test('К5: the next GET /sequences answers the same invoice sequence; the other two stay unset', async () => {
    const patched = await setInvoiceStart(COMPANY_K5_GET, '150');
    expect(patched.status).toBe(200);
    const { status, body } = await listSequences(COMPANY_K5_GET);
    expect(status).toBe(200);
    expect(responseIssues(registryRoute('GET', LIST_PATH), status, body)).toEqual([]);
    expect(invoiceOf(body)).toEqual(patched.body); // К5 "следващият GET /sequences връща същото"
    expect(itemsOf(body).map((s) => s['kind'])).toEqual(['invoice', 'protocol_117', 'sales_report']); // "винаги в реда"
    expect(itemsOf(body).slice(1).map(fieldsOf)).toEqual([unset('protocol_117'), unset('sales_report')]); // only invoice is set
  });
});

describe('К6: the mock of PATCH for a sequence with the start number set', () => {
  test('К6: answers 409 START_NUMBER_ALREADY_SET "Началният номер вече е зададен на 01.12.2026 и не се сменя"', async () => {
    expect((await setInvoiceStart(COMPANY_K6, '150')).status).toBe(200); // the number is set
    const { status, body } = await setInvoiceStart(COMPANY_K6, '200'); // with the current version: not a VERSION_CONFLICT
    expect(status).toBe(409); // К6
    expect(body).toMatchObject({ error: { code: 'START_NUMBER_ALREADY_SET', message: ALREADY_SET_MESSAGE } }); // К6
    expect(responseIssues(registryRoute('PATCH', SET_START_PATH), status, body)).toEqual([]); // a declared error
  });
});

describe('Mocks: the sequences are a resource of handlers.ts', () => {
  test('handlersByResource has "sequences" with the two mocks', () => {
    expect(Object.keys(handlersByResource)).toContain('sequences'); // "Какво правим": mocks/sequences
    expect(handlersByResource['sequences']?.length ?? 0).toBeGreaterThanOrEqual(2); // GET and PATCH
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К1: the query key of the generated GET hook starts with ["company", companyId] (ADR-001 §4). Orval names the key
// function `get<Name>QueryKey` (operationId = the `name` of the route), with the path parameters in order.

describe('К1: the query key of the generated hook of GET /sequences', () => {
  test('К1: starts with ["company", companyId, "sequences"]', () => {
    const r = registryRoute('GET', LIST_PATH);
    const fnName = `get${r.name.charAt(0).toUpperCase()}${r.name.slice(1)}QueryKey`;
    const fn: unknown = Object.entries(generated).find(([name]) => name === fnName)?.[1];
    if (typeof fn !== 'function') throw new Error(`generated/ has no key function ${fnName} for ${r.path}`);
    const key: unknown = Reflect.apply(fn, undefined, [COMPANY_K1]);
    expect(Array.isArray(key) ? key.slice(0, 3) : key).toEqual(['company', COMPANY_K1, 'sequences']); // К1; ADR-001 §4
  });
});
