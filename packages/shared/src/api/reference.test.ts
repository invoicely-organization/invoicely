// INV-115 "Договор: ДДС третирания, мерни единици, курсове и файлове": the registry, the schemas and the enums of
// packages/shared. К1 (the registry, openapi.json and the generated hooks), К4 (the query schema of the rate), К5, К7,
// К8 and the enums of "Какво правим". The mocks (К2, К3, К4, К6) are tested in apps/web/src/shared/api/mocks; К9 and
// К10 in packages/shared/src/staging-config.test.ts.
//
// Contract this test assumes (the task names the paths, the fields and the enums, not every shape; say so in the PR if
// it differs, and the test author decides):
// - The three routes are records of `routes` (INV-106 registry), found by method and path without /api/v1:
//     GET /companies/{companyId}/vat-treatments            query { documentKind, date }
//     GET /companies/{companyId}/fx-rates                  query { currency, date }
//     GET /companies/{companyId}/files/{fileId}/download-url
//   The path parameter of the file is `fileId`, as in the table of the task.
// - `@invoicely/shared` exports DOCUMENT_KINDS, DOCUMENT_STATUSES, ISSUED_DOCUMENT_STATUSES, SEQUENCE_KINDS,
//   FX_RATE_SOURCES, CURRENCIES (arrays of strings, in the order of the task) and UNITS: an array of
//   { code, name, shortName } ("код, име, кратко" of the task; `shortName` is the name this test chose).
// - `fxRateSchema` (primitives.ts, "An exchange rate") is the schema of the rate: text with exactly 6 decimals (К5).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import {
  CURRENCIES,
  DOCUMENT_KINDS,
  DOCUMENT_STATUSES,
  FX_RATE_SOURCES,
  ISSUED_DOCUMENT_STATUSES,
  SEQUENCE_KINDS,
  UNITS,
} from '../index.ts';
import { ERROR_CODES, ERROR_STATUS } from './errors.ts';
import { fxRateSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';
import { routes } from './routes.ts';

const VAT_TREATMENTS_PATH = '/companies/{companyId}/vat-treatments'; // "Какво правим", Маршрути
const FX_RATES_PATH = '/companies/{companyId}/fx-rates'; // "Какво правим", Маршрути
const DOWNLOAD_URL_PATH = '/companies/{companyId}/files/{fileId}/download-url'; // "Какво правим", Маршрути

function registryRoute(path: string): ApiRoute {
  const found = routes.find((r) => r.method === 'GET' && r.path === path);
  if (found === undefined) {
    throw new Error(`no GET ${path} in the registry; routes: ${routes.map((r) => `${r.method} ${r.path}`).join(', ')}`);
  }
  return found;
}

function querySchema(route: ApiRoute) {
  if (route.query === undefined) throw new Error(`${route.name} has no query schema`);
  return route.query;
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const generatedDir = join(repoRoot, 'apps/web/src/shared/api/generated');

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

// ---------------------------------------------------------------------------------------------------------------
// К1

describe('К1: the three routes in the registry, openapi.json and the generated hooks', () => {
  test('К1: the registry has the three read-only GET routes with the errors of the task', () => {
    const vat = registryRoute(VAT_TREATMENTS_PATH);
    const fx = registryRoute(FX_RATES_PATH);
    const file = registryRoute(DOWNLOAD_URL_PATH);
    for (const r of [vat, fx, file]) {
      expect(r.access, r.name).toBe('read'); // "Маршрути ... само четене"
      expect(r.idempotencyKey, r.name).toBe(false); // ADR-002 §8: a GET takes no Idempotency-Key
    }
    expect(vat.errors).toContain('VALIDATION_FAILED'); // Маршрути: vat-treatments "Грешки 400"
    expect(fx.errors).toContain('FX_RATE_NOT_FOUND'); // Маршрути: fx-rates "404 FX_RATE_NOT_FOUND"
    expect(file.errors).toContain('NOT_FOUND'); // Маршрути: download-url "404"
    expect(file.errors).toContain('STORAGE_NOT_CONFIGURED'); // Маршрути: download-url "503 STORAGE_NOT_CONFIGURED"
  });

  test('К1: each route belongs to its module (ADR-002 §9, ADR-011)', () => {
    expect(registryRoute(VAT_TREATMENTS_PATH).module).toBe('chart'); // ADR-002 §9 "Сметкоплан и правила (chart, fx)"; ADR-011 vat_treatments -> chart
    expect(registryRoute(FX_RATES_PATH).module).toBe('fx'); // ADR-002 §9 "GET /fx-rates ... модул fx"
    expect(registryRoute(DOWNLOAD_URL_PATH).module).toBe('files'); // ADR-002 §9 "Файлове"; ADR-011 files -> files
  });

  test('К1: openapi.json has the three routes, with their query parameters', () => {
    const doc = JSON.parse(readFileSync(join(repoRoot, 'packages/shared/openapi.json'), 'utf8')) as {
      paths?: Record<string, Record<string, { operationId?: string; parameters?: { name: string; in: string }[] }>>;
    };
    const paths = doc.paths ?? {};
    const query = (p: string) => (paths[p]?.['get']?.parameters ?? []).filter((x) => x.in === 'query').map((x) => x.name);
    const vat = '/api/v1/companies/{companyId}/vat-treatments'; // К1
    const fx = '/api/v1/companies/{companyId}/fx-rates'; // К1
    const file = '/api/v1/companies/{companyId}/files/{fileId}/download-url'; // К1
    for (const p of [vat, fx, file]) expect(paths[p]?.['get'], `openapi.json has no GET ${p}`).toBeDefined();
    expect(query(vat).sort()).toEqual(['date', 'documentKind']); // Маршрути: "?documentKind=&date="
    expect(query(fx).sort()).toEqual(['currency', 'date']); // Маршрути: "?currency=&date="
  });

  test('К1: generated/ has a hook for each route whose query key starts with ["company", companyId]', () => {
    const files = filesUnder(generatedDir).filter((f) => /\.tsx?$/.test(f));
    const cases: [ApiRoute, RegExp][] = [
      [registryRoute(VAT_TREATMENTS_PATH), /\[\s*['"]company['"]\s*,\s*companyId\s*,\s*['"]vat-treatments['"]/],
      [registryRoute(FX_RATES_PATH), /\[\s*['"]company['"]\s*,\s*companyId\s*,\s*['"]fx-rates['"]/],
      [
        registryRoute(DOWNLOAD_URL_PATH),
        /\[\s*['"]company['"]\s*,\s*companyId\s*,\s*['"]files['"]\s*,\s*fileId\s*,\s*['"]download-url['"]/,
      ],
    ];
    for (const [r, key] of cases) {
      const hook = `use${r.name.charAt(0).toUpperCase()}${r.name.slice(1)}`; // Orval: operationId -> use<Name>
      const exporting = new RegExp(`export\\s+(?:const|function)\\s+${hook}\\b`);
      const file = files.find((f) => exporting.test(readFileSync(f, 'utf8')));
      expect(file, `no generated hook ${hook} for ${r.path}`).toBeDefined();
      // К1; ADR-001 §4: the key of a company starts with ["company", companyId].
      expect(readFileSync(file ?? '', 'utf8'), `the key of ${hook}`).toMatch(key);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К2 and К3: the query of the vat treatments (the answers of the mock are tested in apps/web).

describe('К2: the query of GET /vat-treatments', () => {
  test('К2: documentKind=invoice&date=2026-12-01 passes the query schema', () => {
    const q = querySchema(registryRoute(VAT_TREATMENTS_PATH));
    expect(q.safeParse({ documentKind: 'invoice', date: '2026-12-01' }).success).toBe(true); // К2
  });

  test('К3: documentKind=protocol_117 and documentKind=sales_report pass the query schema', () => {
    const q = querySchema(registryRoute(VAT_TREATMENTS_PATH));
    expect(q.safeParse({ documentKind: 'protocol_117', date: '2026-12-01' }).success).toBe(true); // К3
    expect(q.safeParse({ documentKind: 'sales_report', date: '2026-12-01' }).success).toBe(true); // К3
  });

  test('Маршрути: a documentKind outside DOCUMENT_KINDS or a date that is not YYYY-MM-DD does not pass (400)', () => {
    const q = querySchema(registryRoute(VAT_TREATMENTS_PATH));
    expect(q.safeParse({ documentKind: 'receipt', date: '2026-12-01' }).success).toBe(false); // Маршрути "Грешки 400"
    expect(q.safeParse({ documentKind: 'invoice', date: '01.12.2026' }).success).toBe(false); // ADR-002 §8 dates
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К4 and К5: the rate.

describe('К4: the query and the answer of GET /fx-rates', () => {
  test('К4: currency=USD&date=2026-11-30 passes the query schema, currency=XXX does not', () => {
    const q = querySchema(registryRoute(FX_RATES_PATH));
    expect(q.safeParse({ currency: 'USD', date: '2026-11-30' }).success).toBe(true); // К4
    expect(q.safeParse({ currency: 'XXX', date: '2026-11-30' }).success).toBe(false); // К4 "за currency=XXX заявката не минава схемата"
  });

  test('К4: the answer schema takes { currency: "USD", rate: "1.080000", rateDate: "2026-11-27", source: "ecb" }', () => {
    const answer = { currency: 'USD', rate: '1.080000', rateDate: '2026-11-27', source: 'ecb' }; // К4
    expect(registryRoute(FX_RATES_PATH).response.safeParse(answer).success).toBe(true);
  });

  test('К4: CURRENCIES are EUR and the 29 currencies of the ECB of the task', () => {
    // "Изброими стойности": CURRENCIES.
    expect([...CURRENCIES].sort()).toEqual(
      [
        'EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CZK', 'DKK', 'HUF', 'PLN', 'RON', 'SEK', 'NOK', 'ISK', 'TRY', 'AUD', 'CAD',
        'CNY', 'HKD', 'NZD', 'SGD', 'KRW', 'ZAR', 'INR', 'BRL', 'MXN', 'ILS', 'IDR', 'MYR', 'PHP', 'THB',
      ].sort(),
    );
    expect(CURRENCIES).not.toContain('BGN'); // CLAUDE.md "no lev"
  });

  test('К4: FX_RATE_SOURCES are ecb, bnb, fixed and manual', () => {
    expect(FX_RATE_SOURCES).toEqual(['ecb', 'bnb', 'fixed', 'manual']); // "Изброими стойности"; ADR-003 §20
  });
});

describe('К5: the rate is text with 6 decimals', () => {
  const answer = { currency: 'USD', rateDate: '2026-11-27', source: 'ecb' };

  test('К5: the answer schema of /fx-rates refuses the rate 1.08 as a number', () => {
    const fx = registryRoute(FX_RATES_PATH).response;
    expect(fx.safeParse({ ...answer, rate: 1.08 }).success).toBe(false); // К5 "получи 1.08 като число, ... го отказва"
    expect(fx.safeParse({ ...answer, rate: '1.08' }).success).toBe(false); // К5 "текст с 6 знака след точката"
    expect(fx.safeParse({ ...answer, rate: '1.080000' }).success).toBe(true); // К4, К5
  });

  test('К5: fxRateSchema refuses a number and text without exactly 6 decimals', () => {
    expect(fxRateSchema.safeParse(1.08).success).toBe(false); // К5
    expect(fxRateSchema.safeParse('1.08').success).toBe(false); // К5
    expect(fxRateSchema.safeParse('1.0800000').success).toBe(false); // К5: 7 decimals
    expect(fxRateSchema.safeParse('1.083000').success).toBe(true); // ADR-002 §8 "fxRate": "1.083000"
    expect(fxRateSchema.safeParse('0.875000').success).toBe(true); // Agent notes: GBP 0.875000
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К6: the answer schema of the download address.

describe('К6: the answer schema of GET /files/{fileId}/download-url', () => {
  test('К6: { url, expiresAt } passes; a moment without a time zone does not', () => {
    const schema = registryRoute(DOWNLOAD_URL_PATH).response;
    const url = 'https://storage.example.supabase.co/object/sign/files/f-0417.pdf?token=abc';
    expect(schema.safeParse({ url, expiresAt: '2026-12-01T10:05:00Z' }).success).toBe(true); // К6
    expect(schema.safeParse({ url, expiresAt: '2026-12-01T10:05:00' }).success).toBe(false); // К6 "ISO с часова зона"
    expect(schema.safeParse({ expiresAt: '2026-12-01T10:05:00Z' }).success).toBe(false); // К6 url is required
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К7: the units.

// "Изброими стойности": UNITS (код, име, кратко).
const EXPECTED_UNITS = [
  { code: 'H87', name: 'брой', shortName: 'бр.' },
  { code: 'HUR', name: 'час', shortName: 'час' },
  { code: 'DAY', name: 'ден', shortName: 'ден' },
  { code: 'MON', name: 'месец', shortName: 'мес.' },
  { code: 'ANN', name: 'година', shortName: 'год.' },
  { code: 'KGM', name: 'килограм', shortName: 'кг' },
  { code: 'GRM', name: 'грам', shortName: 'г' },
  { code: 'TNE', name: 'тон', shortName: 'т' },
  { code: 'LTR', name: 'литър', shortName: 'л' },
  { code: 'MTR', name: 'метър', shortName: 'м' },
  { code: 'MTK', name: 'квадратен метър', shortName: 'м²' },
  { code: 'MTQ', name: 'кубичен метър', shortName: 'м³' },
  { code: 'KMT', name: 'километър', shortName: 'км' },
  { code: 'KWH', name: 'киловатчас', shortName: 'кВтч' },
  { code: 'SET', name: 'комплект', shortName: 'к-т' },
];

describe('К7: UNITS', () => {
  test('К7: the codes are different and each has a name and a short name', () => {
    const codes = UNITS.map((u) => u.code);
    expect(new Set(codes).size).toBe(codes.length); // К7 "кодовете са различни"
    for (const u of UNITS) {
      expect(u.name.trim(), `${u.code} has no name`).not.toBe(''); // К7 "всеки има име"
      expect(u.shortName.trim(), `${u.code} has no short name`).not.toBe(''); // К7 "и кратко име"
    }
  });

  test('К7: H87 is "бр." and HUR is "час"', () => {
    expect(UNITS.find((u) => u.code === 'H87')?.shortName).toBe('бр.'); // К7
    expect(UNITS.find((u) => u.code === 'HUR')?.shortName).toBe('час'); // К7
  });

  test('К7: UNITS are the 15 units of the task, with their names and short names', () => {
    const actual = UNITS.map((u) => ({ code: u.code, name: u.name, shortName: u.shortName }));
    expect(actual).toEqual(EXPECTED_UNITS); // "Изброими стойности": UNITS
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К8: the error codes.

describe('К8: ERROR_CODES', () => {
  test('К8: ERROR_CODES has FX_RATE_NOT_FOUND and STORAGE_NOT_CONFIGURED', () => {
    expect(ERROR_CODES).toContain('FX_RATE_NOT_FOUND'); // К8
    expect(ERROR_CODES).toContain('STORAGE_NOT_CONFIGURED'); // К8
  });

  test('К8: FX_RATE_NOT_FOUND is 404 and STORAGE_NOT_CONFIGURED is 503', () => {
    const status: Readonly<Record<string, number>> = ERROR_STATUS;
    expect(status['FX_RATE_NOT_FOUND']).toBe(404); // Маршрути: "404 FX_RATE_NOT_FOUND"
    expect(status['STORAGE_NOT_CONFIGURED']).toBe(503); // Маршрути: "503 STORAGE_NOT_CONFIGURED"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The other enums of "Какво правим" (no criterion of their own; the values are the table of the task).

describe('Какво правим: the enums of packages/shared', () => {
  test('DOCUMENT_KINDS', () => {
    expect(DOCUMENT_KINDS).toEqual([
      'invoice', 'debit_note', 'credit_note', 'protocol_117', 'sales_report', 'customs_declaration', 'other',
    ]); // "Изброими стойности"
  });

  test('DOCUMENT_STATUSES (in the database)', () => {
    expect(DOCUMENT_STATUSES).toEqual([
      'draft', 'uploaded', 'extracted', 'review', 'ready', 'posted', 'exported', 'void',
    ]); // "Изброими стойности"
  });

  test('ISSUED_DOCUMENT_STATUSES (in the API of issuing)', () => {
    expect(ISSUED_DOCUMENT_STATUSES).toEqual(['draft', 'issued', 'void']); // "Изброими стойности"
  });

  test('SEQUENCE_KINDS', () => {
    expect(SEQUENCE_KINDS).toEqual(['invoice', 'protocol_117', 'sales_report']); // "Изброими стойности"
  });
});
