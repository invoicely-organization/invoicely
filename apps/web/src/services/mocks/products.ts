import {
  type Product,
  SERVICE_CN8_CODE,
  SERVICE_CN8_CODE_MESSAGE,
  VALIDATION_FAILED_MESSAGE,
  createProductSchema,
  productCodeExistsMessage,
  productMatches,
  productsQuerySchema,
  updateProductSchema,
} from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import type { z } from 'zod';
import { jsonBody, withoutKey } from './common';

// The mocks of the products of a company: GET and POST /products, GET /products/next-code, GET and PATCH
// /products/{productId}. Made-up ids; "1 · Консултантски услуги" and "2 · Лаптоп" are the examples of the task, and a
// stopped product with a code of the accountant's own shows that `active=true` leaves it out. The mocks keep no state:
// a created or changed product is answered, not stored.

const PRODUCTS: readonly Product[] = [
  {
    id: '0193d150-0001-7a00-8000-000000000001',
    code: '1',
    name: 'Консултантски услуги',
    kind: 'service',
    unitCode: 'HUR',
    cn8Code: '00000000',
    defaultUnitPrice: '100',
    priceCurrency: 'EUR',
    isActive: true,
    version: 1,
  },
  {
    id: '0193d150-0002-7a00-8000-000000000002',
    code: '2',
    name: 'Лаптоп',
    kind: 'goods',
    unitCode: 'H87',
    cn8Code: '84713000',
    defaultUnitPrice: '1000',
    priceCurrency: 'EUR',
    isActive: true,
    version: 1,
  },
  {
    id: '0193d150-0003-7a00-8000-000000000003',
    code: 'АРХ-01',
    name: 'Абонамент за поддръжка на принтер',
    kind: 'service',
    unitCode: 'MON',
    cn8Code: '00000000',
    defaultUnitPrice: '25.5',
    priceCurrency: 'USD',
    isActive: false,
    version: 2,
  },
];

// The id of a new product in the mock.
const NEW_PRODUCT_ID = '0193d150-00ff-7a00-8000-0000000000ff';

const byCode = (a: Product, b: Product) => a.code.localeCompare(b.code, 'bg', { numeric: true });

function validationFailed(error: z.ZodError) {
  const fields = error.issues.map((i) => ({ path: i.path.map(String).join('.'), code: i.code, message: i.message }));
  return HttpResponse.json(
    { error: { code: 'VALIDATION_FAILED', message: VALIDATION_FAILED_MESSAGE, details: { fields } } },
    { status: 400 },
  );
}

// A field refused by a rule that needs the stored product; the same shape as a refusal of the schema.
function fieldRefused(path: string, message: string) {
  return HttpResponse.json(
    {
      error: {
        code: 'VALIDATION_FAILED',
        message: VALIDATION_FAILED_MESSAGE,
        details: { fields: [{ path, code: 'custom', message }] },
      },
    },
    { status: 400 },
  );
}

function codeExists(code: string) {
  return HttpResponse.json(
    { error: { code: 'PRODUCT_CODE_EXISTS', message: productCodeExistsMessage(code) } },
    { status: 409 },
  );
}

function notFound() {
  return HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'Няма такъв продукт' } }, { status: 404 });
}

// The next number after the largest number among the codes ("1", "2" -> "3"); codes that are not numbers do not count.
function nextCode(): string {
  const numbers = PRODUCTS.map((p) => p.code)
    .filter((code) => /^\d+$/.test(code))
    .map(Number);
  return String(Math.max(0, ...numbers) + 1);
}

export const productsHandlers = [
  http.get('*/api/v1/companies/:companyId/products/next-code', () => HttpResponse.json({ code: nextCode() })),

  http.get('*/api/v1/companies/:companyId/products', ({ request }) => {
    const parsed = productsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return validationFailed(parsed.error);
    const { q, active } = parsed.data;
    const items = PRODUCTS.filter((p) => active !== 'true' || p.isActive)
      .filter((p) => productMatches(p, q ?? ''))
      .toSorted(byCode);
    return HttpResponse.json({ items, nextCursor: null });
  }),

  http.post('*/api/v1/companies/:companyId/products', async ({ request }) => {
    const missing = withoutKey(request);
    if (missing !== null) return missing;
    const parsed = createProductSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return validationFailed(parsed.error);
    if (PRODUCTS.some((p) => p.code === parsed.data.code)) return codeExists(parsed.data.code);
    const created: Product = { id: NEW_PRODUCT_ID, ...parsed.data, version: 1 };
    return HttpResponse.json(created, { status: 201 });
  }),

  // The price in another currency, by made-up rates of the ECB for one euro (1.0968 USD, 0.8452 GBP); a day after
  // 2026-12-18 has no rate yet.
  http.get('*/api/v1/companies/:companyId/products/:productId/price', ({ params, request }) => {
    const found = PRODUCTS.find((p) => p.id === String(params['productId']));
    if (found === undefined) return notFound();
    const url = new URL(request.url);
    const currency = url.searchParams.get('currency') ?? 'EUR';
    const date = url.searchParams.get('date') ?? '2026-12-18';
    const rates: Record<string, string> = { USD: '1.096800', GBP: '0.845200' };
    const base = { currency, productPrice: found.defaultUnitPrice, productCurrency: found.priceCurrency };
    if (found.defaultUnitPrice === null || found.priceCurrency === currency) return HttpResponse.json({ ...base, unitPrice: found.defaultUnitPrice, rates: [], missingRate: null });
    const needed = [found.priceCurrency, currency].filter((c) => c !== 'EUR');
    const missing = date > '2026-12-18' ? needed[0] : needed.find((c) => rates[c] === undefined);
    if (missing !== undefined) return HttpResponse.json({ ...base, unitPrice: null, rates: [], missingRate: missing });
    const rateOf = (c: string): number => (c === 'EUR' ? 1 : Number(rates[c]));
    const unitPrice = ((Number(found.defaultUnitPrice) * rateOf(currency)) / rateOf(found.priceCurrency)).toFixed(2);
    return HttpResponse.json({ ...base, unitPrice, rates: needed.map((c) => ({ currency: c, rate: rates[c], rateDate: date })), missingRate: null });
  }),

  http.get('*/api/v1/companies/:companyId/products/:productId', ({ params }) => {
    const found = PRODUCTS.find((p) => p.id === String(params['productId']));
    return found === undefined ? notFound() : HttpResponse.json(found);
  }),

  http.patch('*/api/v1/companies/:companyId/products/:productId', async ({ params, request }) => {
    const parsed = updateProductSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return validationFailed(parsed.error);
    const found = PRODUCTS.find((p) => p.id === String(params['productId']));
    if (found === undefined) return notFound();
    const { version, ...changes } = parsed.data;
    if (version !== found.version) {
      return HttpResponse.json(
        { error: { code: 'VERSION_CONFLICT', message: 'Някой друг е сменил продукта. Отвори го наново.' } },
        { status: 409 },
      );
    }
    const code = changes.code ?? found.code;
    if (PRODUCTS.some((p) => p.id !== found.id && p.code === code)) return codeExists(code);
    const kind = changes.kind ?? found.kind;
    // The rules the schema cannot check, because they need the stored product (the api does the same): a
    // service takes no code but "00000000", and a service that becomes goods does not keep "00000000".
    const givenCn8Code = changes.cn8Code ?? '';
    if (kind === 'service' && givenCn8Code !== '' && givenCn8Code !== SERVICE_CN8_CODE) {
      return fieldRefused('cn8Code', SERVICE_CN8_CODE_MESSAGE);
    }
    const keptCn8Code = found.kind === 'service' ? null : found.cn8Code;
    const cn8Code = kind === 'service' ? SERVICE_CN8_CODE : changes.cn8Code === undefined ? keptCn8Code : changes.cn8Code;
    const changed: Product = {
      ...found,
      code,
      name: changes.name ?? found.name,
      kind,
      unitCode: changes.unitCode ?? found.unitCode,
      cn8Code,
      defaultUnitPrice: changes.defaultUnitPrice === undefined ? found.defaultUnitPrice : changes.defaultUnitPrice,
      priceCurrency: changes.priceCurrency ?? found.priceCurrency,
      isActive: changes.isActive ?? found.isActive,
      version: found.version + 1,
    };
    return HttpResponse.json(changed);
  }),
];
