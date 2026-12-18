import { EXPENSE_TREATMENT_CODES, type ExpenseTreatment } from '@invoicely/domain/expense';
import { basisKindOf, salesTreatmentCodes } from '@invoicely/domain/vat';
import type { BasisKind } from '@invoicely/shared';
import type { DocumentKind, Product } from '@invoicely/shared';
import type { CompanyTx, SystemCompanyTx } from '../../common/db/index.js';
import {
  type DocumentKindVersion,
  type VatTreatmentVersion,
  findDocumentKind,
  findProduct,
  findProductsByIds,
  findVatTreatment,
  findVatTreatmentVersions,
  findVatTreatmentDays,
  findVatTreatmentsInForce,
} from './documents.repository.js';
import {
  type DocumentRelation,
  type DocumentVatTotalRow,
  type IssuedDocumentLineRow,
  type IssuedDocumentRow,
  type LinkedDocumentRow,
  type SalesDocumentListRow,
  type SalesDocumentsFilter,
  type SalesDocumentsPosition,
  type SalesMonthSumRow,
  type SequenceNumberRow,
  type SequenceNumbersQuery,
  type UnpaidSumRow,
  findDocumentsPointingTo,
  findIssuedDocument,
  findLinkedDocuments,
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
  DocumentRelation,
  DocumentVatTotalRow,
  LinkedDocumentRow,
  IssuedDocumentLineRow,
  SalesDocumentListRow,
  SalesDocumentsFilter,
  SalesDocumentsPosition,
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

// The versions `ids` whose days do not hold `date`: a line copied from an older document may carry one that no longer
// holds on the date of the new one.
export async function listTreatmentsOutOfDate(
  tx: CompanyTx | SystemCompanyTx,
  ids: readonly string[],
  date: string,
): Promise<{ readonly id: string; readonly code: string; readonly title: string; readonly validFrom: string; readonly validTo: string | null }[]> {
  const versions = await findVatTreatmentDays(tx, [...new Set(ids)]);
  return versions.filter((version) => version.validFrom > date || (version.validTo !== null && version.validTo < date));
}

export interface SalesTreatmentsFilter {
  readonly documentKind: DocumentKind;
  // The date of the tax event of the document, else its date of issue ('YYYY-MM-DD').
  readonly date: string;
  // Whether the company is registered for VAT on that date (isVatRegisteredOn of packages/domain).
  readonly vatRegistered: boolean;
}

// A treatment of a sale with the kind of its supply without VAT (basisKindOf of packages/domain).
export type SalesTreatment = VatTreatmentVersion & { readonly basisKind: BasisKind | null };

// The treatments a sale document of this kind may carry (salesTreatmentCodes of packages/domain), each in the
// version in force on the date, in the order of the rule.
export async function listSalesTreatments(tx: CompanyTx | SystemCompanyTx, filter: SalesTreatmentsFilter): Promise<SalesTreatment[]> {
  const versions = await findVatTreatmentsInForce(tx, salesTreatmentCodes(filter.documentKind, filter.vatRegistered), filter.date);
  return versions.map((version) => ({ ...version, basisKind: basisKindOf(version) }));
}

// The treatments a line by rate of an expense may carry (EXPENSE_TREATMENT_CODES of packages/domain), each in the
// version in force on the date, in the order of the choice. The same for every kind and every supplier.
export function listExpenseTreatments(tx: CompanyTx | SystemCompanyTx, date: string): Promise<VatTreatmentVersion[]> {
  return findVatTreatmentsInForce(tx, EXPENSE_TREATMENT_CODES, date);
}

// Every version of the treatments of an expense, each with its days: the rule takes the one in force on the date of
// the expense (treatmentsOn of packages/domain).
export async function listExpenseTreatmentVersions(tx: CompanyTx | SystemCompanyTx): Promise<ExpenseTreatment[]> {
  const versions = await findVatTreatmentVersions(tx, EXPENSE_TREATMENT_CODES);
  return versions.map((version) => ({
    id: version.id, code: version.code, title: version.title, rateBp: version.rateBp, requiresProtocol117: version.requiresProtocol117, validFrom: version.validFrom, validTo: version.validTo,
  }));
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

// The documents `ids` the company issues, as another document names them; an id it does not have is left out.
export function linkedDocuments(tx: CompanyTx | SystemCompanyTx, ids: readonly string[]): Promise<LinkedDocumentRow[]> {
  return findLinkedDocuments(tx, ids);
}

// The documents that point to the document `id` (its notes, the invoice by it, the one made in its place), the oldest
// first, each with how it points.
export function documentsPointingTo(tx: CompanyTx | SystemCompanyTx, id: string): Promise<(LinkedDocumentRow & { readonly relation: DocumentRelation })[]> {
  return findDocumentsPointingTo(tx, id);
}

// One page of the register of the sales documents: from the newest date of issue down, in a day from the largest
// number down, after the place `after`.
export function listSalesDocuments(
  tx: CompanyTx,
  filter: SalesDocumentsFilter,
  page: { readonly after: SalesDocumentsPosition | null; readonly limit: number },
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
