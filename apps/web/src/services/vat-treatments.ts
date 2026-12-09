import { getListVatTreatmentsQueryKey, listVatTreatments, useListVatTreatments } from './generated';
import type { ListVatTreatments200ItemsItem, ListVatTreatmentsDocumentKind } from './generated/model';
import { REFERENCE_FRESH_MS, prefetch } from './query-client';

// The VAT treatments a document of a company may carry on a date (INV-119; ADR-006): GET
// /companies/{companyId}/vat-treatments through the generated client (ADR-001 §4). A reference list: fresh for an hour.
export type VatTreatment = ListVatTreatments200ItemsItem;

export function useVatTreatments(companyId: string, documentKind: ListVatTreatmentsDocumentKind, date: string) {
  return useListVatTreatments(companyId, { documentKind, date }, { query: { retry: false, staleTime: REFERENCE_FRESH_MS } });
}

// Ahead of the screen (a link pointed at): the same key and request as useVatTreatments.
export function prefetchVatTreatments(companyId: string, documentKind: ListVatTreatmentsDocumentKind, date: string): void {
  const params = { documentKind, date };
  prefetch(getListVatTreatmentsQueryKey(companyId, params), (signal) => listVatTreatments(companyId, params, { signal }), REFERENCE_FRESH_MS);
}
