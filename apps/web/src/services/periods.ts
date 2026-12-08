import { getListPeriodsQueryKey, listPeriods, useListPeriods } from './generated';
import { prefetch } from './query-client';
import type { ListPeriods200, ListPeriods200FiscalYearsItem, ListPeriods200ItemsItem } from './generated/model';

// The months and the fiscal years of a company (INV-83; ADR-005 §1): GET /companies/{companyId}/periods through the
// generated client (ADR-001 §4).
export type Period = ListPeriods200ItemsItem;
export type PeriodKind = Period['kind'];
export type FiscalYear = ListPeriods200FiscalYearsItem;
export type PeriodList = ListPeriods200;

// ADR-001 §4: the key starts with the company; a change of the start date refreshes it.
export const periodKeys = {
  list: (companyId: string) => getListPeriodsQueryKey(companyId),
};

// A failed load is shown at once with "Опитай пак" (ADR-001 §13); the user repeats it, not the cache.
export function usePeriods(companyId: string) {
  return useListPeriods(companyId, { query: { retry: false } });
}

export function prefetchPeriods(companyId: string): void {
  prefetch(periodKeys.list(companyId), (signal) => listPeriods(companyId, { signal }));
}
