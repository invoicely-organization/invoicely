import { keepPreviousData, useInfiniteQuery, type QueryClient } from '@tanstack/react-query';
import { getCounterparty, getGetCounterpartyQueryKey, getListCounterpartiesQueryKey, getListOwedQueryKey, listCounterparties, listOwed, useGetCounterparty, useListOwed } from './generated';
import type { GetCounterparty200, UpdateCounterpartyBody } from './generated/model';
import { cursorPagesOptions } from './cursor-pages';
import { prefetch, queryClient } from './query-client';

// The counterparties of a company through the generated client: the
// list by name with the search, one counterparty, and the keys under which the cache holds them.
export type Counterparty = GetCounterparty200;
export type CounterpartyType = Counterparty['type'];
export type CounterpartyChanges = Omit<UpdateCounterpartyBody, 'version'>;

// The keys start with the company; a write refreshes every list under `lists`.
export const counterpartyKeys = {
  lists: (companyId: string) => [...getListCounterpartiesQueryKey(companyId), 'pages'] as const,
  pages: (companyId: string, q: string) => [...getListCounterpartiesQueryKey(companyId), 'pages', q] as const,
  one: (companyId: string, counterpartyId: string) => getGetCounterpartyQueryKey(companyId, counterpartyId),
};

// One page of the list by name: 100 counterparties and the cursor of the next page.
function pagesOptions(companyId: string, q: string) {
  return cursorPagesOptions(counterpartyKeys.pages(companyId, q), (cursor, signal) =>
    listCounterparties(companyId, { ...(q === '' ? {} : { q }), ...(cursor === null ? {} : { cursor }) }, { signal }),
  );
}

// The list page after page (the next one near the end of the list). While another search loads, the rows
// of the last one stay.
export function useCounterpartyPages(companyId: string, q: string) {
  return useInfiniteQuery({ ...pagesOptions(companyId, q), placeholderData: keepPreviousData });
}

/** One counterparty; with `null` (none chosen yet) nothing is asked. */
export function useCounterparty(companyId: string, counterpartyId: string | null) {
  return useGetCounterparty(companyId, counterpartyId ?? '', { query: { retry: false, enabled: counterpartyId !== null } });
}

/** The first counterparties that match `q`, for the choice of a counterparty. */
export async function searchCounterparties(companyId: string, q: string, signal?: AbortSignal): Promise<readonly Counterparty[]> {
  const page = await listCounterparties(companyId, { q }, signal === undefined ? {} : { signal });
  return page.items;
}

// „Дължи“: what each counterparty owes on its unpaid sales documents, in euro cents, by the id of the counterparty;
// one that owes nothing is not in it. The sums come ready from the api. A failed load leaves the list without them.
export function useOwed(companyId: string): ReadonlyMap<string, number> | undefined {
  return useListOwed(companyId, { query: { select: (owed) => new Map(owed.items.map((item) => [item.counterpartyId, item.owedEurCents])) } }).data;
}

/** After a sales document is issued, paid or voided: what its counterparty owes is read again. */
export function refreshOwed(cache: QueryClient, companyId: string): void {
  void cache.invalidateQueries({ queryKey: getListOwedQueryKey(companyId) });
}

export function prefetchCounterparties(companyId: string, q: string): void {
  void queryClient.prefetchInfiniteQuery(pagesOptions(companyId, q));
  prefetch(getListOwedQueryKey(companyId), (signal) => listOwed(companyId, { signal }));
}

export function prefetchCounterparty(companyId: string, counterpartyId: string): void {
  prefetch(counterpartyKeys.one(companyId, counterpartyId), (signal) => getCounterparty(companyId, counterpartyId, { signal }));
}
