import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { blobOfBase64, saveBlob } from '../helpers/save-file';
import {
  createSalesDocument,
  deleteSalesDocument,
  getGetSalesDocumentQueryKey,
  getListSalesDocumentsQueryKey,
  getSalesDocument,
  getSalesDocumentPdf,
  issueSalesDocument,
  listSalesDocuments,
  setSalesDocumentPayment,
  updateSalesDocument,
  useGetSalesDocument,
  voidSalesNumber,
} from './generated';
import type { UpdateSalesDocumentBody } from './generated/model';
import type { GetSalesDocument200, ListSalesDocuments200ItemsItem, ListSalesDocuments200MonthsItem, ListSalesDocumentsKind, ListSalesDocumentsState } from './generated/model';
import { refreshOwed } from './counterparties';
import { cursorPagesOptions } from './cursor-pages';
import { prefetch, queryClient } from './query-client';

// The sales documents of a company: the register, one document from „Фактура“ through its changes to „Издай“ or
// „Изтрий“, „Платена“, the PDF and „Анулирай номера“, the routes under /companies/{companyId}/sales-documents through
// the generated client. The rows, the months, the sums and what remains before „Издай“ come ready from the api;
// nothing is worked out here.
export type SalesDocument = GetSalesDocument200;
export type SalesDocumentLine = SalesDocument['lines'][number];
export type PaymentMethod = SalesDocument['paymentMethod'];
/** A draft as a change sends it: the whole draft with the version it was read at. */
export type SalesDocumentChange = UpdateSalesDocumentBody;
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

// „Фактура“: a new draft of an invoice, made at once with its number; one Idempotency-Key for a click.
export function useNewInvoice(companyId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (key: string) => createSalesDocument(companyId, { kind: 'invoice' }, { 'Idempotency-Key': key }),
    onSuccess: (document) => keepSalesDocument(cache, companyId, document),
  });
}

/** A change of a draft; the answer is the draft as the api keeps it, with its sums and what remains. */
export async function changeSalesDocument(companyId: string, documentId: string, change: SalesDocumentChange): Promise<SalesDocument> {
  const document = await updateSalesDocument(companyId, documentId, change);
  // A draft owes nothing: only the document and the registers.
  queryClient.setQueryData(salesDocumentKeys.one(companyId, document.id), document);
  void queryClient.invalidateQueries({ queryKey: salesDocumentKeys.registers(companyId) });
  return document;
}

/** „Издай“ of a draft at this version; what its counterparty owes is read again (through `keepSalesDocument`). */
export async function issueDraft(companyId: string, documentId: string, version: number, key: string): Promise<SalesDocument> {
  const document = await issueSalesDocument(companyId, documentId, { version }, { 'Idempotency-Key': key });
  keepSalesDocument(queryClient, companyId, document);
  return document;
}

/** „Изтрий“ of a draft: it leaves the cache and the registers are read again. Nothing owed changes. */
export async function deleteDraft(companyId: string, documentId: string): Promise<void> {
  await deleteSalesDocument(companyId, documentId);
  queryClient.removeQueries({ queryKey: salesDocumentKeys.one(companyId, documentId) });
  void queryClient.invalidateQueries({ queryKey: salesDocumentKeys.registers(companyId) });
}

// „Свали PDF“: the server makes the PDF of the issued document at the click and the browser saves it.
export function useDownloadPdf(companyId: string, documentId: string) {
  return useMutation({
    mutationFn: async () => {
      const pdf = await getSalesDocumentPdf(companyId, documentId);
      saveBlob(blobOfBase64(pdf.contentBase64, 'application/pdf'), pdf.fileName);
    },
  });
}
