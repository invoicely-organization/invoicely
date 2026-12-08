import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { getCounterparty, getGetCounterpartyQueryKey, getListCounterpartiesQueryKey, listCounterparties, useGetCounterparty } from './generated';
import type { GetCounterparty200, UpdateCounterpartyBody } from './generated/model';
import { prefetch, queryClient } from './query-client';

// The counterparties of a company (INV-143; the contract of INV-132) through the generated client (ADR-001 §4): the
// list by name with the search, one counterparty, and the keys under which the cache holds them.
export type Counterparty = GetCounterparty200;
export type CounterpartyType = Counterparty['type'];
export type CounterpartyChanges = Omit<UpdateCounterpartyBody, 'version'>;

// ADR-001 §4: the keys start with the company; a write refreshes every list under `lists`.
export const counterpartyKeys = {
  lists: (companyId: string) => [...getListCounterpartiesQueryKey(companyId), 'pages'] as const,
  pages: (companyId: string, q: string) => [...getListCounterpartiesQueryKey(companyId), 'pages', q] as const,
  one: (companyId: string, counterpartyId: string) => getGetCounterpartyQueryKey(companyId, counterpartyId),
};

// One page of the list by name: 100 counterparties and the cursor of the next page.
function pagesOptions(companyId: string, q: string) {
  return {
    queryKey: counterpartyKeys.pages(companyId, q),
    queryFn: ({ signal, pageParam }: { signal: AbortSignal; pageParam: string | null }) =>
      listCounterparties(companyId, { ...(q === '' ? {} : { q }), ...(pageParam === null ? {} : { cursor: pageParam }) }, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (last: { nextCursor: string | null }) => last.nextCursor,
    // A failed load is shown at once with "Опитай пак" (ADR-001 §13); the user repeats it, not the cache.
    retry: false,
  };
}

// The list page after page (ADR-001 §15: the next one near the end of the list). While another search loads, the rows
// of the last one stay.
export function useCounterpartyPages(companyId: string, q: string) {
  return useInfiniteQuery({ ...pagesOptions(companyId, q), placeholderData: keepPreviousData });
}

export function useCounterparty(companyId: string, counterpartyId: string) {
  return useGetCounterparty(companyId, counterpartyId, { query: { retry: false } });
}

/** The first counterparties that match `q`, for the choice of a counterparty (INV-223 К14). */
export async function searchCounterparties(companyId: string, q: string, signal?: AbortSignal): Promise<readonly Counterparty[]> {
  const page = await listCounterparties(companyId, { q }, signal === undefined ? {} : { signal });
  return page.items;
}

export function prefetchCounterparties(companyId: string, q: string): void {
  void queryClient.prefetchInfiniteQuery(pagesOptions(companyId, q));
}

export function prefetchCounterparty(companyId: string, counterpartyId: string): void {
  prefetch(counterpartyKeys.one(companyId, counterpartyId), (signal) => getCounterparty(companyId, counterpartyId, { signal }));
}
