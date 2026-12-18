import { useInfiniteQuery, useQuery, type QueryClient } from '@tanstack/react-query';
import { todaySofia } from '../helpers/date';
import { cursorPagesOptions } from './cursor-pages';
import {
  confirmExpense as postConfirmation,
  deleteExpense as sendDelete,
  dismissExpenseProblem,
  getExpense,
  getGetExpenseQueryKey,
  getListConfirmedExpensesQueryKey,
  getListPendingExpensesQueryKey,
  getListVatTreatmentsQueryKey,
  listConfirmedExpenses,
  listPendingExpenses,
  listVatTreatments,
  moveExpense as postMove,
  rejectExpense as postRejection,
  reopenExpense as postReopening,
  rescanExpense as postRescan,
  updateExpense,
  uploadExpense,
} from './generated';
import type { GetExpense200, GetExpense200ProblemsItem, ListConfirmedExpenses200ItemsItem, ListPendingExpenses200ItemsItem, RejectExpenseBody, UpdateExpenseBody, UploadExpense200 } from './generated/model';
import { REFERENCE_FRESH_MS, prefetch } from './query-client';

// The expenses of a company through the generated client: what is being scanned or awaits a confirmation, and the
// upload of a file. This file comes with the screen, not in the first load (`prefetchWith` of its route).
export type PendingExpense = ListPendingExpenses200ItemsItem;
export type UploadedExpense = UploadExpense200;
/** A row of the table „Потвърдени“: a confirmed expense or a rejected one. */
export type ConfirmedExpense = ListConfirmedExpenses200ItemsItem;
/** Why an expense is rejected, as „Отхвърли“ sends it. */
export type ExpenseRejection = Omit<RejectExpenseBody, 'version'>;

/** An expense as its drawer shows it: the form, the pages of its file and what is flagged. */
export type Expense = GetExpense200;
export type ExpenseProblem = GetExpense200ProblemsItem;
/** The form of an expense as it is sent: everything of the body but the version. */
export type ExpenseValues = Omit<UpdateExpenseBody, 'version'>;

export const expenseKeys = {
  pending: (companyId: string) => getListPendingExpensesQueryKey(companyId),
  confirmed: (companyId: string) => getListConfirmedExpensesQueryKey(companyId),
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

function confirmedOptions(companyId: string) {
  return cursorPagesOptions(expenseKeys.confirmed(companyId), (cursor, signal) => listConfirmedExpenses(companyId, cursor === null ? {} : { cursor }, { signal }));
}

// The table „Потвърдени“ by pages of 100 expenses, from the newest date of issue down; each page carries the sums of
// its months.
export function useConfirmedExpenses(companyId: string) {
  return useInfiniteQuery(confirmedOptions(companyId));
}

/** „Потвърди“, with the version read. The expense leaves „За проверка“ and is a row of the table: both are read again. */
export async function confirmExpense(cache: QueryClient, companyId: string, expenseId: string, version: number): Promise<Expense> {
  const confirmed = await postConfirmation(companyId, expenseId, { version });
  void cache.invalidateQueries({ queryKey: expenseKeys.pending(companyId) });
  void cache.invalidateQueries({ queryKey: expenseKeys.confirmed(companyId) });
  return confirmed;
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

// The expense changed its place: the blocks of „За проверка“ and the table „Потвърдени“ are read again.
function refreshLists(cache: QueryClient, companyId: string): void {
  void cache.invalidateQueries({ queryKey: expenseKeys.pending(companyId) });
  void cache.invalidateQueries({ queryKey: expenseKeys.confirmed(companyId) });
}

// The answer of an action is the expense as it is now: the drawer shows it at once.
function kept(cache: QueryClient, companyId: string, expense: Expense): Expense {
  cache.setQueryData(expenseKeys.one(companyId, expense.id), expense);
  refreshLists(cache, companyId);
  return expense;
}

/**
 * „Сканирай наново“, with the version read: the expense is being scanned again, and its block in „За проверка“ shows
 * it. A confirmed one leaves the table until it is confirmed again.
 */
export async function rescanExpense(cache: QueryClient, companyId: string, expenseId: string, version: number): Promise<Expense> {
  return kept(cache, companyId, await postRescan(companyId, expenseId, { version }));
}

/** „Отхвърли“, with the reason: the expense leaves „За проверка“ and is a row of the table, in no sum. */
export async function rejectExpense(cache: QueryClient, companyId: string, expenseId: string, version: number, rejection: ExpenseRejection): Promise<Expense> {
  return kept(cache, companyId, await postRejection(companyId, expenseId, { ...rejection, version }));
}

/** „Върни за проверка“ on a rejected expense and „Поправи“ on a confirmed one: it awaits a confirmation again. */
export async function reopenExpense(cache: QueryClient, companyId: string, expenseId: string, version: number): Promise<Expense> {
  return kept(cache, companyId, await postReopening(companyId, expenseId, { version }));
}

// The expense is no longer of this company: nothing asks for it again, and the lists are read anew.
function gone(cache: QueryClient, companyId: string, expenseId: string): void {
  cache.removeQueries({ queryKey: expenseKeys.one(companyId, expenseId) });
  refreshLists(cache, companyId);
}

/** „Изтрий“ of an expense that was never confirmed. */
export async function deleteExpense(cache: QueryClient, companyId: string, expenseId: string): Promise<void> {
  await sendDelete(companyId, expenseId);
  gone(cache, companyId, expenseId);
}

/** „Премести във …“: the expense and its file leave this company for `toCompanyId`. */
export async function moveExpense(cache: QueryClient, companyId: string, expenseId: string, version: number, toCompanyId: string): Promise<void> {
  await postMove(companyId, expenseId, { version, companyId: toCompanyId });
  gone(cache, companyId, expenseId);
  refreshLists(cache, toCompanyId);
}

/** „Вярно е“ on a warning. */
export function dismissProblem(companyId: string, expenseId: string, version: number, problemId: string): Promise<Expense> {
  return dismissExpenseProblem(companyId, expenseId, { version, problemId });
}

// The treatments of a line by rate of an expense: the same five for every kind of document, in force on the date the
// rate is decided by, as the rule takes it (treatmentDateOf of packages/domain): the date of the tax event, else the
// date of issue, else today. The expense as it is kept, before and after its confirmation. A reference list: fresh for
// an hour.
export function useExpenseTreatments(companyId: string, expense: Pick<Expense, 'taxEventDate' | 'issueDate'>) {
  const date = expense.taxEventDate ?? expense.issueDate ?? todaySofia();
  const params = { documentKind: 'invoice', date, direction: 'expense' } as const;
  return useQuery({
    queryKey: getListVatTreatmentsQueryKey(companyId, params),
    queryFn: ({ signal }) => listVatTreatments(companyId, params, { signal }),
    staleTime: REFERENCE_FRESH_MS,
    retry: false,
  });
}
