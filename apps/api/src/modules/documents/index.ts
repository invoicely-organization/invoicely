// documents (L1): owns documents, document_lines, document_kinds, vat_treatments, products, ai_extractions,
// company_memory; queue documents.extract; uses companies, counterparties, workspaces, audit.
// Why: ADR-011 Модули и собственост на данните. INV-156: the table products and the routes listProducts, createProduct,
// getNextProductCode, getProduct and updateProduct of the registry (DocumentsService, by the rules of the contract of
// INV-150), and documentsQueries for the other modules: getProduct and listProductsByIds (the products of the lines of
// an issued document, for invoicing). INV-119: the reference table document_kinds (the kinds of documents with the code
// of the VAT journals) and documentsQueries.getDocumentKind; the reference table vat_treatments (the VAT treatments of the
// sales, with the cells of the VAT return): the route listVatTreatments of the registry (what a document of this kind
// may carry on this date for this company, by its VAT registration read through companiesQueries) and
// documentsQueries.getVatTreatment and listSalesTreatments. INV-219: the tables documents and document_lines for the
// documents a company issues: IssuedDocumentsService writes a draft with its lines, marks it issued and gives it its
// PDF, each in the transaction of module invoicing, which decides what is written; documentsQueries.getIssuedDocument,
// listIssuedDocuments, issuedDocumentsTotals and getIssueDate read them. After „Издай“ the triggers of the initial migration
// keep the document and its lines. INV-226: a draft keeps the number written in it (requested_number, the initial migration).
// The other tables and the queue come with their tasks.
// Import it only through this file.
export { DocumentsModule } from './documents.module.js';
export { DocumentsService } from './documents.service.js';
export { IssuedDocumentsService } from './issued-documents.service.js';
export type { IssuedDraft, IssuedMark } from './issued-documents.service.js';
export type { IssuedDocument, SalesTreatmentsFilter, VatTreatmentVersion } from './documents.queries.js';
export * as documentsQueries from './documents.queries.js';
