import { keepPreviousData, skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { blobOfBase64, saveBlob } from '../helpers/save-file';
import { getIssuedInvoicePdf, previewIssuedInvoice } from './generated';
import type { CreateIssuedInvoiceBody, PreviewIssuedInvoice200, PreviewIssuedInvoiceBody } from './generated/model';
import { queryClient } from './query-client';

// The draft of a sales invoice: the routes under /companies/{companyId}/issued-invoices through the generated client
// (a new draft, the sums of the form, a change, „Издай“ and the PDF). The register and the reading of a document are
// services/sales-documents.
export type InvoiceDraft = CreateIssuedInvoiceBody;
export type InvoiceSums = PreviewIssuedInvoice200;
/** The draft the sums are asked for, with the saved draft it is typed in: its own number is not counted against it. */
export type InvoicePreviewDraft = PreviewIssuedInvoiceBody;

// The sums of the same draft are not asked again within this time.
const SUMS_FRESH_MS = 30_000;

// Under the company, as every key of the generated client (query-key.ts).
const sumsKey = (companyId: string, draft: InvoicePreviewDraft | null) => ['company', companyId, 'issued-invoices', 'preview', draft] as const;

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
    queryKey: sumsKey(companyId, draft),
    queryFn: draft === null ? skipToken : ({ signal }) => previewIssuedInvoice(companyId, draft, { signal }),
    staleTime: SUMS_FRESH_MS,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

/** The sums of this very draft, from the cache when they are fresh. */
export function readInvoiceSums(companyId: string, draft: InvoicePreviewDraft): Promise<InvoiceSums> {
  return queryClient.fetchQuery({
    queryKey: sumsKey(companyId, draft),
    queryFn: ({ signal }) => previewIssuedInvoice(companyId, draft, { signal }),
    staleTime: SUMS_FRESH_MS,
  });
}
