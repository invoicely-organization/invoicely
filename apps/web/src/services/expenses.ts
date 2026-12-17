import { useQuery, type QueryClient } from '@tanstack/react-query';
import {
  dismissExpenseProblem,
  getExpense,
  getGetExpenseQueryKey,
  getListPendingExpensesQueryKey,
  getListVatTreatmentsQueryKey,
  listPendingExpenses,
  listVatTreatments,
  updateExpense,
  uploadExpense,
} from './generated';
import type { GetExpense200, GetExpense200ProblemsItem, ListPendingExpenses200ItemsItem, UpdateExpenseBody, UploadExpense200 } from './generated/model';
import { REFERENCE_FRESH_MS, prefetch } from './query-client';

// The expenses of a company through the generated client: what is being scanned or awaits a confirmation, and the
// upload of a file. This file comes with the screen, not in the first load (`prefetchWith` of its route).
export type PendingExpense = ListPendingExpenses200ItemsItem;
export type UploadedExpense = UploadExpense200;

/** An expense as its drawer shows it: the form, the pages of its file and what is flagged. */
export type Expense = GetExpense200;
export type ExpenseProblem = GetExpense200ProblemsItem;
/** The form of an expense as it is sent: everything of the body but the version. */
export type ExpenseValues = Omit<UpdateExpenseBody, 'version'>;

export const expenseKeys = {
  pending: (companyId: string) => getListPendingExpensesQueryKey(companyId),
  one: (companyId: string, expenseId: string) => getGetExpenseQueryKey(companyId, expenseId),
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

/** The open expense. While it is being scanned it is asked again every 2 seconds, so its form fills by itself. */
export function useExpense(companyId: string, expenseId: string) {
  return useQuery({
    queryKey: expenseKeys.one(companyId, expenseId),
    queryFn: ({ signal }) => getExpense(companyId, expenseId, { signal }),
    retry: false,
    refetchInterval: (query) => (query.state.data?.status === 'scanning' ? SCAN_POLL_MS : false),
  });
}

/** A fresh read of the expense: the signed addresses of its pages live a few minutes. */
export function readExpense(companyId: string, expenseId: string): Promise<Expense> {
  return getExpense(companyId, expenseId);
}

/** The whole form as it is typed, with the version read; the answer is the expense as the api keeps it. */
export function saveExpense(companyId: string, expenseId: string, version: number, values: ExpenseValues): Promise<Expense> {
  return updateExpense(companyId, expenseId, { ...values, version });
}

/** „Вярно е“ on a warning. */
export function dismissProblem(companyId: string, expenseId: string, version: number, problemId: string): Promise<Expense> {
  return dismissExpenseProblem(companyId, expenseId, { version, problemId });
}

// The treatments of a line by rate of an expense: the same five for every kind of document, in force on the date. A
// reference list: fresh for an hour.
export function useExpenseTreatments(companyId: string, date: string) {
  const params = { documentKind: 'invoice', date, direction: 'expense' } as const;
  return useQuery({
    queryKey: getListVatTreatmentsQueryKey(companyId, params),
    queryFn: ({ signal }) => listVatTreatments(companyId, params, { signal }),
    staleTime: REFERENCE_FRESH_MS,
    retry: false,
  });
}
