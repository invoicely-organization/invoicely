import { keepPreviousData, useInfiniteQuery, useQuery, type QueryClient } from '@tanstack/react-query';
import {
  getGetIssuedInvoicePdfQueryKey,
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
} from './generated/model';
import { cursorPagesOptions } from './cursor-pages';
import { prefetch, queryClient } from './query-client';
import { sequenceKeys } from './sequences';

// The issued invoices of a company (INV-219; ADR-009): the routes under /companies/{companyId}/issued-invoices through
// the generated client (ADR-001 §4).
export type IssuedInvoice = GetIssuedInvoice200;
export type IssuedInvoiceRow = ListIssuedInvoices200ItemsItem;
export type IssuedInvoiceTotals = ListIssuedInvoices200['totals'];
export type IssuedInvoiceStatus = ListIssuedInvoicesStatus;
export type InvoiceDraft = CreateIssuedInvoiceBody;
export type InvoiceSums = PreviewIssuedInvoice200;

/** What the list „Продажби“ is asked for: the status, the dates of issue and the text of the search; '' is "any". */
export interface IssuedInvoiceFilters {
  readonly status: IssuedInvoiceStatus | '';
  readonly from: string;
  readonly to: string;
  readonly q: string;
}

// The key of the sums while there is no draft to ask for; never sent.
const EMPTY_DRAFT: InvoiceDraft = { counterpartyId: null, issueDate: '', taxEventDate: '', dueDate: null, currency: 'EUR', bankAccountId: null, note: null, lines: [] };

// How often the PDF of an issued invoice is asked for while it is being made (К6: it is there within 30 seconds).
const PDF_POLL_MS = 2000;
// The sums of the same draft are not asked again within this time.
const SUMS_FRESH_MS = 30_000;
// A signed address is valid for 5 minutes: it is read again before that.
const PDF_FRESH_MS = 4 * 60_000;

// ADR-001 §4: the keys start with the company; a write refreshes the lists under `lists`.
export const issuedInvoiceKeys = {
  lists: (companyId: string) => [...getListIssuedInvoicesQueryKey(companyId), 'pages'] as const,
  pages: (companyId: string, filters: IssuedInvoiceFilters) => [...getListIssuedInvoicesQueryKey(companyId), 'pages', filters] as const,
  one: (companyId: string, invoiceId: string) => getGetIssuedInvoiceQueryKey(companyId, invoiceId),
  pdf: (companyId: string, invoiceId: string) => getGetIssuedInvoicePdfQueryKey(companyId, invoiceId),
  sums: (companyId: string, draft: InvoiceDraft) => [...getListIssuedInvoicesQueryKey(companyId), 'preview', draft] as const,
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

// A failed load is shown at once with "Опитай пак" (ADR-001 §13); the user repeats it, not the cache.
export function useIssuedInvoice(companyId: string, invoiceId: string) {
  return useGetIssuedInvoice(companyId, invoiceId, { query: { retry: false } });
}

export function prefetchIssuedInvoice(companyId: string, invoiceId: string): void {
  prefetch(issuedInvoiceKeys.one(companyId, invoiceId), (signal) => getIssuedInvoice(companyId, invoiceId, { signal }));
}

// The PDF of an issued invoice: asked again every 2 seconds while it is being made, then before its address expires.
export function useIssuedInvoicePdf(companyId: string, invoiceId: string) {
  return useQuery({
    queryKey: issuedInvoiceKeys.pdf(companyId, invoiceId),
    queryFn: ({ signal }) => getIssuedInvoicePdf(companyId, invoiceId, { signal }),
    refetchInterval: (query) => (query.state.data?.status === 'ready' ? PDF_FRESH_MS : PDF_POLL_MS),
    staleTime: 0,
  });
}

function sumsOptions(companyId: string, draft: InvoiceDraft) {
  return {
    queryKey: issuedInvoiceKeys.sums(companyId, draft),
    queryFn: ({ signal }: { signal: AbortSignal }) => previewIssuedInvoice(companyId, draft, { signal }),
    staleTime: SUMS_FRESH_MS,
    retry: false,
  };
}

// The sums of a draft as the server works them out (ADR-001 §5: the browser multiplies nothing), with its warnings;
// nothing is written. While another draft is asked for, the sums of the last one stay. `draft` null asks nothing.
export function useInvoiceSums(companyId: string, draft: InvoiceDraft | null) {
  return useQuery({ ...sumsOptions(companyId, draft ?? EMPTY_DRAFT), enabled: draft !== null, placeholderData: keepPreviousData });
}

/** The sums of this very draft, from the cache when they are fresh. */
export function readInvoiceSums(companyId: string, draft: InvoiceDraft): Promise<InvoiceSums> {
  return queryClient.fetchQuery(sumsOptions(companyId, draft));
}

// After a draft is saved or an invoice issued: the invoice itself is in the cache at once, the lists are read again,
// and so is the next number of the sequence.
export function keepIssuedInvoice(cache: QueryClient, companyId: string, invoice: IssuedInvoice): void {
  cache.setQueryData(issuedInvoiceKeys.one(companyId, invoice.id), invoice);
  void cache.invalidateQueries({ queryKey: issuedInvoiceKeys.lists(companyId) });
  if (invoice.status !== 'draft') void cache.invalidateQueries({ queryKey: sequenceKeys.list(companyId) });
}
