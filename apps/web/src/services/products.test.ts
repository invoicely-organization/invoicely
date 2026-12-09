// INV-226 К10: a typed line becomes a product „освен ако вече има продукт със същото име“. The list of the products
// comes in pages of 100 (INV-156); the product with the same name may be on any page of the search.
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { findProductNamed, type Product } from './products';

vi.mock('../helpers/auth/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../helpers/auth/auth')>();
  return { ...actual, hasSession: async () => true, accessToken: async () => null };
});

const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e26';
const SECOND_PAGE = '0193d150-0002-7a00-8000-000000000100';

function product(n: number, name: string): Product {
  const id = `0193d150-0002-7a00-8000-${String(n).padStart(12, '0')}`;
  return {
    id,
    code: String(n),
    name,
    kind: 'service',
    unitCode: 'HUR',
    defaultUnitPrice: '100',
    cn8Code: '00000000',
    isActive: true,
    version: 1,
  };
}

// 100 products whose names hold „Разработка на софтуер“ on the first page; the one with exactly that name on the second.
const firstPage = Array.from({ length: 100 }, (_, i) => product(i + 1, `Разработка на софтуер, етап ${i + 1}`));
const exact = product(101, 'разработка на софтуер');
const asked: (string | null)[] = [];

const server = setupServer(
  http.get('*/api/v1/companies/:companyId/products', ({ request }) => {
    const cursor = new URL(request.url).searchParams.get('cursor');
    asked.push(cursor);
    return cursor === null ? HttpResponse.json({ items: firstPage, nextCursor: SECOND_PAGE }) : HttpResponse.json({ items: [exact], nextCursor: null });
  }),
);

beforeAll(() => {
  server.listen();
});
afterEach(() => {
  asked.length = 0;
});
afterAll(() => {
  server.close();
});

test('К10: „Разработка на софтуер“ finds the product of the same name on the second page of the search, whatever the capitals', async () => {
  expect(await findProductNamed(COMPANY_ID, 'Разработка на софтуер')).toMatchObject({ id: exact.id });
  expect(asked).toEqual([null, SECOND_PAGE]);
});

test('К10: a name no product has is looked for on every page, and nothing is found', async () => {
  expect(await findProductNamed(COMPANY_ID, 'Абонамент')).toBeUndefined();
  expect(asked).toEqual([null, SECOND_PAGE]);
});
