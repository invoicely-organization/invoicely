import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  getGetSalesDocumentQueryKey,
  getListSalesDocumentsQueryKey,
  getSalesDocument,
  listSalesDocuments,
  setSalesDocumentPayment,
  useGetSalesDocument,
  voidSalesNumber,
} from './generated';
import type { GetSalesDocument200, ListSalesDocuments200ItemsItem, ListSalesDocuments200MonthsItem, ListSalesDocumentsKind, ListSalesDocumentsState } from './generated/model';
import { refreshOwed } from './counterparties';
import { cursorPagesOptions } from './cursor-pages';
import { prefetch, queryClient } from './query-client';

// The sales documents of a company: the register, one document, „Платена“ and „Анулирай номера“, the routes under
// /companies/{companyId}/sales-documents through the generated client. The rows, the months and their sums come ready
// from the api; nothing is worked out here.
export type SalesDocument = GetSalesDocument200;
export type SalesDocumentState = SalesDocument['state'];
export type SalesRegisterRow = ListSalesDocuments200ItemsItem;
export type SalesRegisterDocument = Extract<SalesRegisterRow, { type: 'document' }>;
export type SalesRegisterGap = Extract<SalesRegisterRow, { type: 'gap' }>;
export type SalesRegisterMonth = ListSalesDocuments200MonthsItem;
export type SalesKindFilter = ListSalesDocumentsKind;
export type SalesStateFilter = ListSalesDocumentsState;

/** What the register is asked for: the text of the search, one kind and one state; '' is "any". */
export interface SalesRegisterFilters {
  readonly q: string;
  readonly kind: SalesKindFilter | '';
  readonly state: SalesStateFilter | '';
}

// The keys start with the company; a write refreshes every register under `registers`.
export const salesDocumentKeys = {
  registers: (companyId: string) => [...getListSalesDocumentsQueryKey(companyId), 'pages'] as const,
  register: (companyId: string, filters: SalesRegisterFilters) => [...getListSalesDocumentsQueryKey(companyId), 'pages', filters] as const,
  one: (companyId: string, documentId: string) => getGetSalesDocumentQueryKey(companyId, documentId),
};

function registerOptions(companyId: string, filters: SalesRegisterFilters) {
  const { q, kind, state } = filters;
  return cursorPagesOptions(salesDocumentKeys.register(companyId, filters), (cursor, signal) =>
    listSalesDocuments(
      companyId,
      { ...(q === '' ? {} : { q }), ...(kind === '' ? {} : { kind }), ...(state === '' ? {} : { state }), ...(cursor === null ? {} : { cursor }) },
      { signal },
    ),
  );
}

// The register by pages of 100 documents; the rows of the filter before stay on the screen while the next one loads.
export function useSalesRegister(companyId: string, filters: SalesRegisterFilters) {
  return useInfiniteQuery({ ...registerOptions(companyId, filters), placeholderData: keepPreviousData });
}

export function prefetchSalesRegister(companyId: string, filters: SalesRegisterFilters): void {
  void queryClient.prefetchInfiniteQuery(registerOptions(companyId, filters));
}

// A failed load is shown at once with "Опитай пак"; the user repeats it, not the cache.
export function useSalesDocument(companyId: string, documentId: string) {
  return useGetSalesDocument(companyId, documentId, { query: { retry: false } });
}

export function prefetchSalesDocument(companyId: string, documentId: string): void {
  prefetch(salesDocumentKeys.one(companyId, documentId), (signal) => getSalesDocument(companyId, documentId, { signal }));
}

/** After a document is written: the document itself is in the cache at once, and the registers and what the
 * counterparties owe are read again. */
export function keepSalesDocument(cache: QueryClient, companyId: string, document: SalesDocument): void {
  cache.setQueryData(salesDocumentKeys.one(companyId, document.id), document);
  void cache.invalidateQueries({ queryKey: salesDocumentKeys.registers(companyId) });
  refreshOwed(cache, companyId);
}

// „Платена“ and „Неплатена“ of an issued document, from its row or from its panel: the day is today, of the api.
export function useSetPayment(companyId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ documentId, paid }: { readonly documentId: string; readonly paid: boolean }) => setSalesDocumentPayment(companyId, documentId, { paid }),
    onSuccess: (document) => keepSalesDocument(cache, companyId, document),
  });
}

// „Анулирай номера“ of a gap: one Idempotency-Key for a number, so a second click makes no second document.
export function useVoidNumber(companyId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ number, key }: { readonly number: string; readonly key: string }) => voidSalesNumber(companyId, { number }, { 'Idempotency-Key': key }),
    onSuccess: (document) => keepSalesDocument(cache, companyId, document),
  });
}
