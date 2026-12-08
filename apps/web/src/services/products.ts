import { keepPreviousData, useInfiniteQuery, useQuery, type QueryClient } from '@tanstack/react-query';
import { productSchema } from '@invoicely/shared';
import { z } from 'zod';
import { ApiError } from '../helpers/api-error';
import { getGetNextProductCodeQueryKey, getListProductsQueryKey, getNextProductCode, listProducts } from './generated';
import type { GetProduct200, UpdateProductBody } from './generated/model';
import { cursorPagesOptions, prefetch, queryClient } from './query-client';

// The products and services of a company (INV-156; the contract of INV-150) through the generated client (ADR-001 §4):
// the list by code with the search, the active ones for the choice in a line, the next free code, and the keys under
// which the cache holds them.
export type Product = GetProduct200;
export type ProductKind = Product['kind'];
export type ProductChanges = Omit<UpdateProductBody, 'version'>;

// ADR-001 §4: the keys start with the company; a write refreshes every list under `lists`.
export const productKeys = {
  lists: (companyId: string) => [...getListProductsQueryKey(companyId), 'pages'] as const,
  pages: (companyId: string, q: string) => [...getListProductsQueryKey(companyId), 'pages', q] as const,
  nextCode: (companyId: string) => getGetNextProductCodeQueryKey(companyId),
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

/** The first active products that match `q`, for the choice of a product in a line (INV-224 К10): a stopped one is not offered. */
export async function searchActiveProducts(companyId: string, q: string, signal?: AbortSignal): Promise<readonly Product[]> {
  const page = await listProducts(companyId, { q, active: 'true' }, signal === undefined ? {} : { signal });
  return page.items;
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

// details of a 409 VERSION_CONFLICT (ADR-002 §8): the product as it is now. Who changed it and when are read when the
// api says them (ADR-001 §11 "кой и кога"); the api of INV-156 answers only `current`.
const conflictDetailsSchema = z.object({
  current: productSchema,
  changedBy: z.object({ name: z.string() }).optional(),
  changedAt: z.iso.datetime({ offset: true }).optional(),
});

export interface ProductConflict {
  readonly current: Product;
  readonly who: string | null;
  readonly at: string | null;
}

/** The conflict of a failed save, or null when the error is another one. */
export function productConflictOf(error: unknown): ProductConflict | null {
  if (!(error instanceof ApiError) || error.code !== 'VERSION_CONFLICT') return null;
  const parsed = conflictDetailsSchema.safeParse(error.details);
  if (!parsed.success) return null;
  const { current, changedBy, changedAt } = parsed.data;
  return { current, who: changedBy?.name ?? null, at: changedAt ?? null };
}
