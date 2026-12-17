import { useQuery, type QueryClient } from '@tanstack/react-query';
import { getListPendingExpensesQueryKey, listPendingExpenses, uploadExpense } from './generated';
import type { ListPendingExpenses200ItemsItem, UploadExpense200 } from './generated/model';
import { prefetch } from './query-client';

// The expenses of a company through the generated client: what is being scanned or awaits a confirmation, and the
// upload of a file. This file comes with the screen, not in the first load (`prefetchWith` of its route).
export type PendingExpense = ListPendingExpenses200ItemsItem;
export type UploadedExpense = UploadExpense200;

export const expenseKeys = {
  pending: (companyId: string) => getListPendingExpensesQueryKey(companyId),
};

// While a file is being scanned the list is asked again every 2 seconds, so its block turns „Чака потвърждение“
// without a reload; with nothing being scanned it is not asked again. TanStack Query does not ask while the tab is
// hidden and goes on when it is back.
const SCAN_POLL_MS = 2_000;

export function scanPollInterval(items: readonly Pick<PendingExpense, 'status'>[] | undefined): number | false {
  return items?.some((item) => item.status === 'scanning') === true ? SCAN_POLL_MS : false;
}

export function usePendingExpenses(companyId: string) {
  return useQuery({
    queryKey: expenseKeys.pending(companyId),
    queryFn: ({ signal }) => listPendingExpenses(companyId, { signal }),
    refetchInterval: (query) => scanPollInterval(query.state.data?.items),
  });
}

export function prefetchPendingExpenses(companyId: string): void {
  prefetch(expenseKeys.pending(companyId), (signal) => listPendingExpenses(companyId, { signal }));
}

/** One file becomes an expense. `key` is the Idempotency-Key of this file of this drop: a repeat adds nothing. */
export function uploadExpenseFile(companyId: string, file: File, key: string): Promise<UploadedExpense> {
  return uploadExpense(companyId, { file }, { 'Idempotency-Key': key });
}

export async function refreshPendingExpenses(cache: QueryClient, companyId: string): Promise<void> {
  await cache.invalidateQueries({ queryKey: expenseKeys.pending(companyId) });
}
