import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { blobOfBase64, saveBlob } from '../helpers/save-file';
import {
  createInvoiceByProforma,
  createReplacementDocument,
  createSalesDocument,
  createSalesNote,
  deleteSalesDocument,
  getGetSalesDocumentQueryKey,
  getGetSalesDocumentSheetQueryKey,
  getListSalesDocumentsQueryKey,
  getSalesDocument,
  getSalesDocumentPdf,
  getVoidingProtocolPdf,
  getSalesDocumentUbl,
  issueSalesDocument,
  listSalesDocuments,
  setSalesDocumentPayment,
  updateSalesDocument,
  useGetSalesDocument,
  useGetSalesDocumentSheet,
  voidSalesDocument,
  voidSalesNumber,
} from './generated';
import type { UpdateSalesDocumentBody } from './generated/model';
import type { GetSalesDocument200, GetSalesDocumentSheet200, ListSalesDocuments200ItemsItem, ListSalesDocuments200MonthsItem, ListSalesDocumentsKind, ListSalesDocumentsState } from './generated/model';
import { refreshOwed } from './counterparties';
import { cursorPagesOptions } from './cursor-pages';
import { prefetch, queryClient } from './query-client';

// The sales documents of a company: the register, one document from „Фактура“ or „Проформа“ through its changes to
// „Издай“ or „Изтрий“, „Платена“, the PDF, „Анулирай“, the drafts made from it and „Анулирай номера“, the routes under /companies/{companyId}/sales-documents through
// the generated client. The rows, the months, the sums and what remains before „Издай“ come ready from the api;
// nothing is worked out here.
export type SalesDocument = GetSalesDocument200;
/** The sheet of an issued or a void document: every text that is printed on it, ready. */
export type DocumentSheet = GetSalesDocumentSheet200;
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
/** Another document a document is tied to. */
export type SalesDocumentLink = NonNullable<SalesDocument['corrects']>;
/** What „Фактура“ and „Проформа“ make. */
export type NewDocumentKind = 'invoice' | 'proforma';
/** A draft made from a document: „КИ“, „ДИ“, „Фактура по нея“, „Нов документ на негово място“. */
export type DraftFrom = 'credit_note' | 'debit_note' | 'invoice' | 'replacement';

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

// The documents tied to this one show its state and list it: they are read again.
function refreshLinked(cache: QueryClient, companyId: string, document: SalesDocument): void {
  for (const other of [document.corrects, document.basedOn, document.replaces, ...document.related]) {
    if (other !== null) void cache.invalidateQueries({ queryKey: salesDocumentKeys.one(companyId, other.id) });
  }
}

/** After a document is written: the document itself is in the cache at once, and the registers, the documents tied
 * to it and what the counterparties owe are read again. */
export function keepSalesDocument(cache: QueryClient, companyId: string, document: SalesDocument): void {
  cache.setQueryData(salesDocumentKeys.one(companyId, document.id), document);
  // Its sheet is read again: „Анулирай“ changes what it says.
  void cache.invalidateQueries({ queryKey: getGetSalesDocumentSheetQueryKey(companyId, document.id) });
  refreshLinked(cache, companyId, document);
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

// „Фактура“ and „Проформа“: a new draft, made at once with the next number of its sequence; one Idempotency-Key for
// a click.
export function useNewDocument(companyId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, key }: { readonly kind: NewDocumentKind; readonly key: string }) => createSalesDocument(companyId, { kind }, { 'Idempotency-Key': key }),
    onSuccess: (document) => keepSalesDocument(cache, companyId, document),
  });
}

// „Анулирай“ of an issued document with its reason: what its counterparty owes is read again.
export function useVoidDocument(companyId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ documentId, reason, key }: { readonly documentId: string; readonly reason: string; readonly key: string }) =>
      voidSalesDocument(companyId, documentId, { reason }, { 'Idempotency-Key': key }),
    onSuccess: (document) => keepSalesDocument(cache, companyId, document),
  });
}

// A draft made from a document: a note to an invoice, an invoice by a proforma, a new document in the place of a void
// one. The answer is the new draft; the document it came from lists it.
export function useDraftFrom(companyId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ documentId, make, key }: { readonly documentId: string; readonly make: DraftFrom; readonly key: string }) => {
      const headers = { 'Idempotency-Key': key };
      if (make === 'invoice') return createInvoiceByProforma(companyId, documentId, headers);
      if (make === 'replacement') return createReplacementDocument(companyId, documentId, headers);
      return createSalesNote(companyId, documentId, { kind: make }, headers);
    },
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
  const removed = queryClient.getQueryData<SalesDocument>(salesDocumentKeys.one(companyId, documentId));
  if (removed !== undefined) refreshLinked(queryClient, companyId, removed);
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

// „Покажи документа“: the sheet of an issued or a void document, read when it is opened.
export function useDocumentSheet(companyId: string, documentId: string, open: boolean) {
  return useGetSalesDocumentSheet(companyId, documentId, { query: { enabled: open, retry: false } });
}

// „Протокол за анулиране“ of a void document: the server makes the PDF at the click and the browser saves it.
export function useDownloadProtocol(companyId: string, documentId: string) {
  return useMutation({
    mutationFn: async () => {
      const pdf = await getVoidingProtocolPdf(companyId, documentId);
      saveBlob(blobOfBase64(pdf.contentBase64, 'application/pdf'), pdf.fileName);
    },
  });
}

// „Свали UBL“: the server makes the UBL file (EN 16931) of the issued document at the click and the browser saves it.
// A document the standard cannot hold is refused with the reason as the message.
export function useDownloadUbl(companyId: string, documentId: string) {
  return useMutation({
    mutationFn: async () => {
      const ubl = await getSalesDocumentUbl(companyId, documentId);
      saveBlob(blobOfBase64(ubl.contentBase64, 'application/xml'), ubl.fileName);
    },
  });
}
