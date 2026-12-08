import { getListChartAccountsQueryKey, listChartAccounts, useListChartAccounts } from './generated';
import { prefetch, REFERENCE_FRESH_MS } from './query-client';
import type { ListChartAccounts200ItemsItem } from './generated/model';

// The chart of accounts of a company (INV-83; ADR-003 §9): GET /companies/{companyId}/chart-accounts through the
// generated client (ADR-001 §4). Read only in M1.
export type ChartAccount = ListChartAccounts200ItemsItem;
export type ChartAccountType = ChartAccount['accountType'];

// ADR-001 §4: the key starts with the company; INV-92: a bank account makes, renames and removes its sub-account, so its
// writes refresh the chart.
export const chartAccountKeys = {
  list: (companyId: string) => getListChartAccountsQueryKey(companyId),
};

// A failed load is shown at once with "Опитай пак" (ADR-001 §13); the user repeats it, not the cache.
export function useChartAccounts(companyId: string) {
  // The chart of accounts changes rarely: fresh for an hour (ADR-001 §4).
  return useListChartAccounts(companyId, { query: { retry: false, staleTime: REFERENCE_FRESH_MS } });
}

export function prefetchChartAccounts(companyId: string): void {
  prefetch(chartAccountKeys.list(companyId), (signal) => listChartAccounts(companyId, { signal }), REFERENCE_FRESH_MS);
}
