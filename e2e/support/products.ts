// INV-156 "API: продукти и услуги": helpers for its tests. The products and the texts are those of the task and of the
// contract of INV-150 it names.
//
// Contract these tests assume (INV-150, packages/shared/src/api/products.ts; ADR-002 §8; ADR-003 §1, §5):
// - GET /api/v1/companies/{companyId}/products?q=&active=&cursor= -> 200 { items, nextCursor }, by code (the numbers by
//   size, then the other codes by the alphabet), 100 a page; POST the same address with Idempotency-Key -> 201 with the
//   product.
// - GET .../products/next-code -> 200 { code }; GET, PATCH .../products/{productId} (PATCH with `version`) -> 200.
// - Table app.products (company_id, code, name, kind, cn8_code, unit_code, default_unit_price numeric(18,4), is_stock,
//   is_active, version), as the table of the task names it.
// - Every answer passes the schema of its route in the registry of packages/shared (`expectContract` of
//   support/counterparties.ts).
import { randomUUID } from 'node:crypto';
import { call, type Answer } from './companies';
import { expectContract } from './counterparties';
import { query } from './db';

// The products of the task (К1, К2).
export const USLUGI = { code: '1', name: 'Консултантски услуги', kind: 'service', unitCode: 'HUR', defaultUnitPrice: '100' } as const;
export const LAPTOP = { code: '2', name: 'Лаптоп', kind: 'goods', cn8Code: '84713000' } as const;

// The texts of the task and of the contract of INV-150 („Текстовете на грешките“).
export const PR = {
  codeExists: (code: string) => `Вече има продукт с код ${code}`, // К4
  cn8Code: 'Кодът по КН е 8 цифри', // К5
  unitPrice: 'Въведи цена с до 4 знака след запетаята', // К5
} as const;

export const productsPath = (companyId: string): string => `/companies/${companyId}/products`;
export const productPath = (companyId: string, id: string): string => `${productsPath(companyId)}/${id}`;

export interface ProductAnswer {
  id: string;
  code: string;
  name: string;
  kind: string;
  unitCode: string;
  cn8Code: string | null;
  defaultUnitPrice: string | null;
  isActive: boolean;
  version: number;
}

export function postProduct(token: string, companyId: string, body: unknown, key: string | null = randomUUID()): Promise<Answer> {
  return call(token, 'POST', productsPath(companyId), body, key === null ? {} : { 'Idempotency-Key': key });
}

// A product made through the api (201), its answer.
export async function createProduct(token: string, companyId: string, body: unknown): Promise<ProductAnswer> {
  const r = await postProduct(token, companyId, body);
  if (r.status !== 201) throw new Error(`creating a product: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  expectContract('createProduct', r);
  return r.body as ProductAnswer;
}

export function listProducts(token: string, companyId: string, params: Record<string, string> = {}): Promise<Answer> {
  const q = new URLSearchParams(params).toString();
  return call(token, 'GET', `${productsPath(companyId)}${q === '' ? '' : `?${q}`}`);
}

export function getProduct(token: string, companyId: string, id: string): Promise<Answer> {
  return call(token, 'GET', productPath(companyId, id));
}

export function patchProduct(token: string, companyId: string, id: string, body: unknown): Promise<Answer> {
  return call(token, 'PATCH', productPath(companyId, id), body);
}

export function getNextCode(token: string, companyId: string): Promise<Answer> {
  return call(token, 'GET', `${productsPath(companyId)}/next-code`);
}

export function productsOfAnswer(a: Answer): ProductAnswer[] {
  return (a.body as { items?: ProductAnswer[] } | null)?.items ?? [];
}

// The database ------------------------------------------------------------------------------------------------------

export interface ProductRow {
  id: string;
  code: string;
  name: string;
  kind: string;
  cn8Code: string | null;
  unitCode: string;
  defaultUnitPrice: string | null;
  isStock: boolean;
  isActive: boolean;
  version: number;
}

// The products of a company as stored, the older first; the price as Postgres writes a numeric(18,4) ("100.0000").
export function productsOf(companyId: string): Promise<ProductRow[]> {
  return query<ProductRow>(
    `select id::text as id, code, name, kind, cn8_code as "cn8Code", unit_code as "unitCode",
            default_unit_price::text as "defaultUnitPrice", is_stock as "isStock", is_active as "isActive", version
       from app.products where company_id = $1 order by created_at, id`,
    [companyId],
  );
}
