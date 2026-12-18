import { keepPreviousData, useInfiniteQuery, useQuery, type QueryClient } from '@tanstack/react-query';
import { getGetNextProductCodeQueryKey, getGetProductQueryKey, getListProductsQueryKey, getNextProductCode, getProduct, getProductPrice, listProducts } from './generated';
import type { GetProduct200, GetProductPrice200, UpdateProductBody } from './generated/model';
import { cursorPagesOptions } from './cursor-pages';
import { prefetch, queryClient } from './query-client';

// The products and services of a company through the generated client:
// the list by code with the search, the active ones for the choice in a line, the next free code, and the keys under
// which the cache holds them. This file comes with the screen, not in the first load (`prefetchWith` of its route).
export type Product = GetProduct200;
export type ProductKind = Product['kind'];
export type ProductChanges = Omit<UpdateProductBody, 'version'>;
export type ProductPrice = GetProductPrice200;

// The keys start with the company; a write refreshes every list under `lists`.
export const productKeys = {
  lists: (companyId: string) => [...getListProductsQueryKey(companyId), 'pages'] as const,
  pages: (companyId: string, q: string) => [...getListProductsQueryKey(companyId), 'pages', q] as const,
  nextCode: (companyId: string) => getGetNextProductCodeQueryKey(companyId),
  one: (companyId: string, productId: string) => getGetProductQueryKey(companyId, productId),
};

// One page of the list by code: 100 products and the cursor of the next page.
function pagesOptions(companyId: string, q: string) {
  return cursorPagesOptions(productKeys.pages(companyId, q), (cursor, signal) =>
    listProducts(companyId, { ...(q === '' ? {} : { q }), ...(cursor === null ? {} : { cursor }) }, { signal }),
  );
}

// The list page after page. While another search loads, the rows of the last one stay.
export function useProductPages(companyId: string, q: string) {
  return useInfiniteQuery({ ...pagesOptions(companyId, q), placeholderData: keepPreviousData });
}

export function prefetchProducts(companyId: string, q: string): void {
  void queryClient.prefetchInfiniteQuery(pagesOptions(companyId, q));
}

/** The first active products that match `q`, for the choice of a product in a line: a stopped one is not offered. */
export async function searchActiveProducts(companyId: string, q: string, signal?: AbortSignal): Promise<readonly Product[]> {
  const page = await listProducts(companyId, { q, active: 'true' }, signal === undefined ? {} : { signal });
  return page.items;
}

/** The price of a product in the currency of a document, turned by the rates of the ECB for `date` (the date of its tax
 * event); the api does the arithmetic and says when a rate is not published yet. */
export function productPriceIn(companyId: string, productId: string, currency: string, date: string): Promise<ProductPrice> {
  return getProductPrice(companyId, productId, { currency: currency as ProductPrice['currency'], date });
}

/** The product of the company with exactly this name, stopped or not, whatever the capitals; every
 * page of the search, since more products than a page may hold the name. */
export async function findProductNamed(companyId: string, name: string): Promise<Product | undefined> {
  const wanted = name.trim().toLocaleLowerCase('bg');
  let cursor: string | undefined;
  do {
    const page = await listProducts(companyId, cursor === undefined ? { q: name } : { q: name, cursor });
    const found = page.items.find((product) => product.name.trim().toLocaleLowerCase('bg') === wanted);
    if (found !== undefined) return found;
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return undefined;
}

// The code the api proposes for a new product (the next number). While it is asked there is none, also when the cache
// holds an older one: after a product is added the code of before is taken. A failed ask leaves the code to the user.
export function useNextProductCode(companyId: string, enabled: boolean): { readonly code: string | undefined; readonly loading: boolean } {
  const query = useQuery({
    queryKey: productKeys.nextCode(companyId),
    queryFn: ({ signal }) => getNextProductCode(companyId, { signal }),
    enabled,
    retry: false,
  });
  if (!enabled) return { code: undefined, loading: false };
  return { code: query.isFetching ? undefined : query.data?.code, loading: query.isFetching };
}

export function prefetchNextProductCode(companyId: string): void {
  prefetch(productKeys.nextCode(companyId), (signal) => getNextProductCode(companyId, { signal }));
}

/** After a write: the lists are read again, and the next code is asked again when „Нов продукт или услуга“ opens. */
export async function refreshProducts(cache: QueryClient, companyId: string): Promise<void> {
  void cache.invalidateQueries({ queryKey: productKeys.nextCode(companyId), refetchType: 'none' });
  await cache.invalidateQueries({ queryKey: productKeys.lists(companyId) });
}

// The products with these ids, by id (the lines of a saved draft name their products by id): one request each, kept
// in the cache. A failed one fails the whole read. Each product is a query of its own with its own signal: this read
// is cancelled when its screen is unmounted (React StrictMode does that once at the start in development), and a
// request cancelled with it would stay in the cache as the answer of the product and fail the next read.
export function useProductsById(companyId: string, productIds: readonly string[]) {
  const ids = [...new Set(productIds)].sort();
  return useQuery({
    queryKey: [...getListProductsQueryKey(companyId), 'by-id', ids] as const,
    queryFn: async (): Promise<ReadonlyMap<string, Product>> => {
      const products = await Promise.all(
        ids.map((id) => queryClient.fetchQuery({ queryKey: productKeys.one(companyId, id), queryFn: ({ signal }) => getProduct(companyId, id, { signal }) })),
      );
      return new Map(products.map((product) => [product.id, product]));
    },
    retry: false,
  });
}
