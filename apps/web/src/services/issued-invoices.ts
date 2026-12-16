import { keepPreviousData, skipToken, useInfiniteQuery, useMutation, useQuery, type QueryClient } from '@tanstack/react-query';
import { blobOfBase64, saveBlob } from '../helpers/save-file';
import {
  getGetIssuedInvoiceQueryKey,
  getIssuedInvoice,
  getIssuedInvoicePdf,
  getListIssuedInvoicesQueryKey,
  listIssuedInvoices,
  previewIssuedInvoice,
  useGetIssuedInvoice,
} from './generated';
import type {
  CreateIssuedInvoiceBody,
  GetIssuedInvoice200,
  ListIssuedInvoices200,
  ListIssuedInvoices200ItemsItem,
  ListIssuedInvoicesStatus,
  PreviewIssuedInvoice200,
  PreviewIssuedInvoiceBody,
} from './generated/model';
import { cursorPagesOptions } from './cursor-pages';
import { prefetch, queryClient } from './query-client';

// The issued invoices of a company: the routes under /companies/{companyId}/issued-invoices through the
// generated client.
export type IssuedInvoice = GetIssuedInvoice200;
export type IssuedInvoiceRow = ListIssuedInvoices200ItemsItem;
export type IssuedInvoiceTotals = ListIssuedInvoices200['totals'];
export type IssuedInvoiceStatus = ListIssuedInvoicesStatus;
export type InvoiceDraft = CreateIssuedInvoiceBody;
export type InvoiceSums = PreviewIssuedInvoice200;
/** The draft the sums are asked for, with the saved draft it is typed in: its own number is not counted against it. */
export type InvoicePreviewDraft = PreviewIssuedInvoiceBody;

/** What the list „Продажби“ is asked for: the status, the dates of issue and the text of the search; '' is "any". */
export interface IssuedInvoiceFilters {
  readonly status: IssuedInvoiceStatus | '';
  readonly from: string;
  readonly to: string;
  readonly q: string;
}

// The sums of the same draft are not asked again within this time.
const SUMS_FRESH_MS = 30_000;

// The keys start with the company; a write refreshes the lists under `lists`.
export const issuedInvoiceKeys = {
  lists: (companyId: string) => [...getListIssuedInvoicesQueryKey(companyId), 'pages'] as const,
  pages: (companyId: string, filters: IssuedInvoiceFilters) => [...getListIssuedInvoicesQueryKey(companyId), 'pages', filters] as const,
  one: (companyId: string, invoiceId: string) => getGetIssuedInvoiceQueryKey(companyId, invoiceId),
  sums: (companyId: string, draft: InvoicePreviewDraft | null) => [...getListIssuedInvoicesQueryKey(companyId), 'preview', draft] as const,
};

function pagesOptions(companyId: string, filters: IssuedInvoiceFilters) {
  const { status, from, to, q } = filters;
  return cursorPagesOptions(issuedInvoiceKeys.pages(companyId, filters), (cursor, signal) =>
    listIssuedInvoices(
      companyId,
      {
        ...(status === '' ? {} : { status }),
        ...(from === '' ? {} : { from }),
        ...(to === '' ? {} : { to }),
        ...(q === '' ? {} : { q }),
        ...(cursor === null ? {} : { cursor }),
      },
      { signal },
    ),
  );
}

// The list by pages of 100; the rows of the filter before stay on the screen while the next one loads.
export function useIssuedInvoicePages(companyId: string, filters: IssuedInvoiceFilters) {
  return useInfiniteQuery({ ...pagesOptions(companyId, filters), placeholderData: keepPreviousData });
}

export function prefetchIssuedInvoices(companyId: string, filters: IssuedInvoiceFilters): void {
  void queryClient.prefetchInfiniteQuery(pagesOptions(companyId, filters));
}

// A failed load is shown at once with "Опитай пак"; the user repeats it, not the cache.
export function useIssuedInvoice(companyId: string, invoiceId: string) {
  return useGetIssuedInvoice(companyId, invoiceId, { query: { retry: false } });
}

export function prefetchIssuedInvoice(companyId: string, invoiceId: string): void {
  prefetch(issuedInvoiceKeys.one(companyId, invoiceId), (signal) => getIssuedInvoice(companyId, invoiceId, { signal }));
}

// „Свали PDF“: the server makes the PDF of the issued invoice at the click and the browser saves it.
export function useDownloadIssuedInvoicePdf(companyId: string, invoiceId: string) {
  return useMutation({
    mutationFn: async () => {
      const pdf = await getIssuedInvoicePdf(companyId, invoiceId);
      saveBlob(blobOfBase64(pdf.contentBase64, 'application/pdf'), pdf.fileName);
    },
  });
}

// The sums of a draft as the server works them out (the browser multiplies nothing), with its warnings;
// nothing is written. While another draft is asked for, the sums of the last one stay. `draft` null asks nothing.
export function useInvoiceSums(companyId: string, draft: InvoicePreviewDraft | null) {
  return useQuery({
    queryKey: issuedInvoiceKeys.sums(companyId, draft),
    queryFn: draft === null ? skipToken : ({ signal }) => previewIssuedInvoice(companyId, draft, { signal }),
    staleTime: SUMS_FRESH_MS,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

/** The sums of this very draft, from the cache when they are fresh. */
export function readInvoiceSums(companyId: string, draft: InvoicePreviewDraft): Promise<InvoiceSums> {
  return queryClient.fetchQuery({
    queryKey: issuedInvoiceKeys.sums(companyId, draft),
    queryFn: ({ signal }) => previewIssuedInvoice(companyId, draft, { signal }),
    staleTime: SUMS_FRESH_MS,
  });
}

// After a draft is saved or an invoice issued: the invoice itself is in the cache at once and the lists are read again.
export function keepIssuedInvoice(cache: QueryClient, companyId: string, invoice: IssuedInvoice): void {
  cache.setQueryData(issuedInvoiceKeys.one(companyId, invoice.id), invoice);
  void cache.invalidateQueries({ queryKey: issuedInvoiceKeys.lists(companyId) });
}
