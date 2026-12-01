import { useListChartAccounts } from '../../shared/api/generated';
import type { ListChartAccounts200ItemsItem } from '../../shared/api/generated/model';

// The chart of accounts of a company (INV-83; ADR-003 §9): GET /companies/{companyId}/chart-accounts through the
// generated client (ADR-001 §4). Read only in M1.
export type ChartAccount = ListChartAccounts200ItemsItem;
export type ChartAccountType = ChartAccount['accountType'];

// A failed load is shown at once with "Опитай пак" (ADR-001 §13); the user repeats it, not the cache.
export function useChartAccounts(companyId: string) {
  return useListChartAccounts(companyId, { query: { retry: false } });
}
