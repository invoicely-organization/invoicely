import { salesTreatmentCodes } from '@invoicely/domain/vat';
import type { DocumentKind, Product } from '@invoicely/shared';
import type { CompanyTx, SystemCompanyTx } from '../../common/db/index.js';
import {
  type DocumentKindVersion,
  type VatTreatmentVersion,
  findDocumentKind,
  findProduct,
  findProductsByIds,
  findVatTreatment,
  findVatTreatmentsInForce,
} from './documents.repository.js';
import {
  type DocumentVatTotalRow,
  type IssuedDocumentLineRow,
  type IssuedDocumentRow,
  type SalesDocumentListRow,
  type SalesDocumentsFilter,
  type SalesMonthSumRow,
  type SequenceNumberRow,
  type SequenceNumbersQuery,
  type UnpaidSumRow,
  findIssuedDocument,
  findLines,
  findVatTotals,
  findSequenceNumbers,
  countSalesDocuments,
  listSalesDocuments as listSalesDocumentRows,
  sumSalesDocumentsByMonth,
  sumUnpaidByCounterparty,
} from './issued-documents.repository.js';

export type {
  DocumentKindVersion,
  VatTreatmentVersion,
  DocumentVatTotalRow,
  IssuedDocumentLineRow,
  SalesDocumentListRow,
  SalesDocumentsFilter,
  SalesMonthSumRow,
  SequenceNumberRow,
  SequenceNumbersQuery,
  UnpaidSumRow,
};

// The read-only queries of module documents for other modules (ADR-0004): ready objects, not rows of its tables. The
// company is the one of the transaction; a product of another company is not there (RLS and the condition).

// The product `id` of the company, for a line of an issued document (invoicing); null when the company has none.
export function getProduct(tx: CompanyTx, id: string): Promise<Product | null> {
  return findProduct(tx, id);
}

// The products of the company among `ids`, by code; an id the company does not have is left out.
export function listProductsByIds(tx: CompanyTx, ids: readonly string[]): Promise<Product[]> {
  return findProductsByIds(tx, ids);
}

// The kind of document `code` in the version in force on the date of the document, with the code a document
// of this kind carries in the VAT journals; null for a kind without a row on that date.
export function getDocumentKind(tx: CompanyTx | SystemCompanyTx, code: DocumentKind, date: string): Promise<DocumentKindVersion | null> {
  return findDocumentKind(tx, code, date);
}

// The VAT treatment `id`, in force or not: a document keeps the version it was made with. Null
// when there is no such version.
export function getVatTreatment(tx: CompanyTx | SystemCompanyTx, id: string): Promise<VatTreatmentVersion | null> {
  return findVatTreatment(tx, id);
}

export interface SalesTreatmentsFilter {
  readonly documentKind: DocumentKind;
  // The date of the tax event of the document, else its date of issue ('YYYY-MM-DD').
  readonly date: string;
  // Whether the company is registered for VAT on that date (isVatRegisteredOn of packages/domain).
  readonly vatRegistered: boolean;
}

// The treatments a sale document of this kind may carry (salesTreatmentCodes of packages/domain), each in the
// version in force on the date, in the order of the rule.
export function listSalesTreatments(tx: CompanyTx | SystemCompanyTx, filter: SalesTreatmentsFilter): Promise<VatTreatmentVersion[]> {
  return findVatTreatmentsInForce(tx, salesTreatmentCodes(filter.documentKind, filter.vatRegistered), filter.date);
}

// A document the company issues with its lines in their order; `status` is the one of the database (draft,
// then ready with `issuedAt`).
export interface IssuedDocument extends IssuedDocumentRow {
  readonly lines: readonly IssuedDocumentLineRow[];
  // The base and the VAT of each VAT treatment, in the order the treatments first appear on the lines.
  readonly vatTotals: readonly DocumentVatTotalRow[];
}

// The document `id` the company issues; null when the company has none. With `lock` its row is held until the end of
// the transaction (the issuing of a draft).
export async function getIssuedDocument(tx: CompanyTx | SystemCompanyTx, id: string, lock = false): Promise<IssuedDocument | null> {
  const row = await findIssuedDocument(tx, id, lock);
  if (row === null) return null;
  return { ...row, lines: await findLines(tx, id), vatTotals: await findVatTotals(tx, id) };
}

// One page of the register of the sales documents: from the newest date of issue down, in a day from the largest
// number down, after the document `afterId`.
export function listSalesDocuments(
  tx: CompanyTx,
  filter: SalesDocumentsFilter,
  page: { readonly afterId: string | null; readonly limit: number },
): Promise<SalesDocumentListRow[]> {
  return listSalesDocumentRows(tx, filter, page);
}

// The sums in euro of the documents of the whole filter in `months`, by month, kind and status.
export function salesMonthSums(tx: CompanyTx, filter: SalesDocumentsFilter, months: readonly string[]): Promise<SalesMonthSumRow[]> {
  return sumSalesDocumentsByMonth(tx, filter, months);
}

// The sums in euro of the unpaid documents the company issued, by counterparty, kind and status.
export function unpaidSumsByCounterparty(tx: CompanyTx): Promise<UnpaidSumRow[]> {
  return sumUnpaidByCounterparty(tx);
}

// How many documents the company issues, whatever their status.
export function salesDocumentCount(tx: CompanyTx): Promise<number> {
  return countSalesDocuments(tx);
}

// The numbers of a sequence a rule of the numbering looks at (ADR-0001): see findSequenceNumbers.
export function sequenceNumbers(tx: CompanyTx, query: SequenceNumbersQuery): Promise<SequenceNumberRow[]> {
  return findSequenceNumbers(tx, query);
}
