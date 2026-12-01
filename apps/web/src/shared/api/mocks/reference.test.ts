// INV-115 К2, К3, К4, К6: the MSW mocks of the vat treatments, the rate and the download address answer the values of
// the task and pass the schemas of their routes. К1: the query keys of the generated hooks (at the end).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - The mocks are in `handlers` (handlers.ts, the common list of every resource) and answer the address of the api
//   (apiBaseUrl of apps/web/src/config.ts, any origin, or `*`).
// - The routes are found in the registry `routes` of @invoicely/shared by method and path without /api/v1:
//   /companies/{companyId}/vat-treatments, /companies/{companyId}/fx-rates,
//   /companies/{companyId}/files/{fileId}/download-url.
// - A treatment in the answer has the fields of "ДДС третиране в отговора": id, code, title, vatRateBp (number or
//   null), legalBasis (text or null), requiresVatNumber, viesKind ('goods', 'services' or null). An empty cell of
//   `legalBasis` in the table of the task is null.
import { getResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { responseIssues, routes, type ApiRoute } from '@invoicely/shared';
import { apiBaseUrl } from '../../../config';
import * as generated from '../generated';
import { handlers } from './handlers';

// A made-up company and file (UUID v7, ADR-002 §8).
const COMPANY_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d';
const FILE_ID = '0193c1e8-7a2b-7c3d-8e4f-6a7b8c9d0e1f';

function registryRoute(path: string): ApiRoute {
  const found = routes.find((r) => r.method === 'GET' && r.path === path);
  if (found === undefined) throw new Error(`no GET ${path} in the registry`);
  return found;
}

async function callMock(path: string): Promise<{ status: number; body: unknown }> {
  const url = new URL(`/api/v1${path}`, apiBaseUrl).href;
  const res = await getResponse([...handlers], new Request(url));
  if (res === undefined) throw new Error(`no mock answers GET ${url}`);
  return { status: res.status, body: await res.json() };
}

interface Treatment {
  code: string;
  title: string;
  vatRateBp: number | null;
  legalBasis: string | null;
  requiresVatNumber: boolean;
  viesKind: 'goods' | 'services' | null;
}

// The table "ДДС третиране в отговора" of the task: code, title, vatRateBp, legalBasis, "Иска ДДС номер".
const SALE_STANDARD_20: Treatment = {
  code: 'sale_standard_20', title: '20%', vatRateBp: 2000, legalBasis: null, requiresVatNumber: false, viesKind: null,
};
const SALE_REDUCED_9: Treatment = {
  code: 'sale_reduced_9', title: '9%', vatRateBp: 900, legalBasis: null, requiresVatNumber: false, viesKind: null,
};
const SALE_ICD_GOODS: Treatment = {
  code: 'sale_icd_goods',
  title: '0%: вътреобщностна доставка на стоки',
  vatRateBp: 0,
  legalBasis: 'чл. 53, ал. 1 във връзка с чл. 7 ЗДДС',
  requiresVatNumber: true,
  viesKind: 'goods',
};
const SALE_EXPORT_GOODS: Treatment = {
  code: 'sale_export_goods',
  title: '0%: износ на стоки извън ЕС',
  vatRateBp: 0,
  legalBasis: 'чл. 28 ЗДДС',
  requiresVatNumber: false,
  viesKind: null,
};
const SALE_EU_SERVICES: Treatment = {
  code: 'sale_eu_services',
  title: 'Без ДДС: услуга за фирма от ЕС',
  vatRateBp: null,
  legalBasis: 'чл. 21, ал. 2 ЗДДС, обратно начисляване',
  requiresVatNumber: true,
  viesKind: 'services',
};
const SALE_NON_EU_SERVICES: Treatment = {
  code: 'sale_non_eu_services',
  title: 'Без ДДС: услуга за клиент извън ЕС',
  vatRateBp: null,
  legalBasis: 'чл. 21, ал. 2 ЗДДС',
  requiresVatNumber: false,
  viesKind: null,
};
const SALE_EXEMPT_HOUSING_RENT: Treatment = {
  code: 'sale_exempt_housing_rent',
  title: 'Освободена: наем на жилище на физическо лице',
  vatRateBp: null,
  legalBasis: 'чл. 45, ал. 4 ЗДДС',
  requiresVatNumber: false,
  viesKind: null,
};
const SALE_EXEMPT_LAND_BUILDINGS: Treatment = {
  code: 'sale_exempt_land_buildings',
  title: 'Освободена: земя и стари сгради',
  vatRateBp: null,
  legalBasis: 'чл. 45, ал. 1 и 3 ЗДДС',
  requiresVatNumber: false,
  viesKind: null,
};
const SELF_SUPPLY_GOODS: Treatment = {
  code: 'self_supply_goods',
  title: '20%: стока за лични нужди',
  vatRateBp: 2000,
  legalBasis: 'чл. 6, ал. 3 ЗДДС',
  requiresVatNumber: false,
  viesKind: null,
};
const SELF_SUPPLY_SERVICES: Treatment = {
  code: 'self_supply_services',
  title: '20%: услуга за лични нужди',
  vatRateBp: 2000,
  legalBasis: 'чл. 9, ал. 3 ЗДДС',
  requiresVatNumber: false,
  viesKind: null,
};

function itemsOf(body: unknown): Record<string, unknown>[] {
  const items: unknown = body !== null && typeof body === 'object' && 'items' in body ? body.items : undefined;
  if (!Array.isArray(items)) throw new Error(`the answer has no items: ${JSON.stringify(body)}`);
  return items.filter((i): i is Record<string, unknown> => i !== null && typeof i === 'object');
}

// The fields of the table, by code, sorted by code.
function treatmentsOf(body: unknown): Record<string, unknown>[] {
  return itemsOf(body)
    .map((i) => ({
      code: i['code'],
      title: i['title'],
      vatRateBp: i['vatRateBp'],
      legalBasis: i['legalBasis'],
      requiresVatNumber: i['requiresVatNumber'],
      viesKind: i['viesKind'],
    }))
    .sort((a, b) => String(a.code).localeCompare(String(b.code)));
}

const byCode = (list: Treatment[]) => [...list].sort((a, b) => a.code.localeCompare(b.code));

const VAT_TREATMENTS = '/companies/{companyId}/vat-treatments';
const vatTreatmentsUrl = (documentKind: string, date: string) =>
  `/companies/${COMPANY_ID}/vat-treatments?documentKind=${documentKind}&date=${date}`;

describe('К2: the mock of GET /vat-treatments for an invoice', () => {
  test('К2: documentKind=invoice&date=2026-12-01 answers the eight treatments of an invoice, without sale_not_registered', async () => {
    const { status, body } = await callMock(vatTreatmentsUrl('invoice', '2026-12-01')); // К2
    expect(status).toBe(200);
    // К2: "всички за фактура без sale_not_registered", with the same code, title, vatRateBp and legalBasis.
    expect(treatmentsOf(body)).toEqual(
      byCode([
        SALE_STANDARD_20,
        SALE_REDUCED_9,
        SALE_ICD_GOODS,
        SALE_EXPORT_GOODS,
        SALE_EU_SERVICES,
        SALE_NON_EU_SERVICES,
        SALE_EXEMPT_HOUSING_RENT,
        SALE_EXEMPT_LAND_BUILDINGS,
      ]),
    );
    expect(itemsOf(body).map((i) => i['code'])).not.toContain('sale_not_registered'); // К2
  });

  test('К2: the answer passes the schema of the route', async () => {
    const { status, body } = await callMock(vatTreatmentsUrl('invoice', '2026-12-01'));
    expect(responseIssues(registryRoute(VAT_TREATMENTS), status, body)).toEqual([]); // К2 "минава през схемата"
  });
});

describe('К3: the mock of GET /vat-treatments by kind of document', () => {
  test('К3: documentKind=protocol_117 answers only self_supply_goods and self_supply_services', async () => {
    const { status, body } = await callMock(vatTreatmentsUrl('protocol_117', '2026-12-01'));
    expect(status).toBe(200);
    expect(treatmentsOf(body)).toEqual(byCode([SELF_SUPPLY_GOODS, SELF_SUPPLY_SERVICES])); // К3
    expect(responseIssues(registryRoute(VAT_TREATMENTS), status, body)).toEqual([]);
  });

  test('К3: documentKind=sales_report answers sale_standard_20, sale_reduced_9 and sale_exempt_housing_rent', async () => {
    const { status, body } = await callMock(vatTreatmentsUrl('sales_report', '2026-12-01'));
    expect(status).toBe(200);
    expect(treatmentsOf(body)).toEqual(byCode([SALE_STANDARD_20, SALE_REDUCED_9, SALE_EXEMPT_HOUSING_RENT])); // К3
    expect(responseIssues(registryRoute(VAT_TREATMENTS), status, body)).toEqual([]);
  });
});

const FX_RATES = '/companies/{companyId}/fx-rates';

describe('К4: the mock of GET /fx-rates', () => {
  test('К4: currency=USD&date=2026-11-30 answers the rate 1.080000 of 2026-11-27 from the ECB', async () => {
    const { status, body } = await callMock(`/companies/${COMPANY_ID}/fx-rates?currency=USD&date=2026-11-30`);
    expect(status).toBe(200);
    expect(body).toEqual({ currency: 'USD', rate: '1.080000', rateDate: '2026-11-27', source: 'ecb' }); // К4
    expect(responseIssues(registryRoute(FX_RATES), status, body)).toEqual([]);
  });

  test('К4: currency=ISK answers 404 FX_RATE_NOT_FOUND "Няма курс на ЕЦБ за ISK до 30.11.2026"', async () => {
    const { status, body } = await callMock(`/companies/${COMPANY_ID}/fx-rates?currency=ISK&date=2026-11-30`);
    expect(status).toBe(404); // К4
    expect(body).toMatchObject({
      error: { code: 'FX_RATE_NOT_FOUND', message: 'Няма курс на ЕЦБ за ISK до 30.11.2026' }, // К4
    });
    expect(responseIssues(registryRoute(FX_RATES), status, body)).toEqual([]); // the declared error of the route
  });
});

const DOWNLOAD_URL = '/companies/{companyId}/files/{fileId}/download-url';

describe('К6: the mock of GET /files/{fileId}/download-url', () => {
  test('К6: answers url and expiresAt, a moment in ISO with a time zone', async () => {
    const { status, body } = await callMock(`/companies/${COMPANY_ID}/files/${FILE_ID}/download-url`);
    expect(status).toBe(200);
    const url: unknown = body !== null && typeof body === 'object' && 'url' in body ? body.url : undefined;
    const expiresAt: unknown = body !== null && typeof body === 'object' && 'expiresAt' in body ? body.expiresAt : undefined;
    expect(typeof url).toBe('string'); // К6
    expect(() => new URL(String(url))).not.toThrow(); // К6: an address
    // К6 "момент в ISO с часова зона"; ADR-002 §8 "моменти в ISO с часова зона".
    expect(String(expiresAt)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/);
    expect(responseIssues(registryRoute(DOWNLOAD_URL), status, body)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К1: the query key of each generated hook. Since INV-188 the key is built at run time by the key function of Orval's
// configuration, so the generated key functions are called and their return values compared (as in INV-188
// e2e/contract-query-keys.test.mjs). Orval names the key function of a route `get<Name>QueryKey` (operationId = the
// `name` of the route in the registry), with the path parameters in order, then the query.

function keyOf(path: string, args: unknown[]): unknown {
  const r = registryRoute(path);
  const fnName = `get${r.name.charAt(0).toUpperCase()}${r.name.slice(1)}QueryKey`;
  const fn: unknown = Object.entries(generated).find(([name]) => name === fnName)?.[1];
  if (typeof fn !== 'function') throw new Error(`generated/ has no key function ${fnName} for ${r.path}`);
  return Reflect.apply(fn, undefined, args);
}

function prefix(key: unknown, n: number): unknown[] {
  if (!Array.isArray(key)) throw new Error(`the key is not an array: ${JSON.stringify(key)}`);
  return key.slice(0, n);
}

describe('К1: the query key of each generated hook starts with ["company", companyId]', () => {
  test('К1: GET /vat-treatments', () => {
    const key = keyOf(VAT_TREATMENTS, [COMPANY_ID, { documentKind: 'invoice', date: '2026-12-01' }]);
    expect(prefix(key, 3)).toEqual(['company', COMPANY_ID, 'vat-treatments']); // К1; ADR-001 §4
  });

  test('К1: GET /fx-rates', () => {
    const key = keyOf(FX_RATES, [COMPANY_ID, { currency: 'USD', date: '2026-11-30' }]);
    expect(prefix(key, 3)).toEqual(['company', COMPANY_ID, 'fx-rates']); // К1; ADR-001 §4
  });

  test('К1: GET /files/{fileId}/download-url', () => {
    const key = keyOf(DOWNLOAD_URL, [COMPANY_ID, FILE_ID]);
    expect(prefix(key, 5)).toEqual(['company', COMPANY_ID, 'files', FILE_ID, 'download-url']); // К1; ADR-001 §4
  });
});
