// documents (L1): owns documents, document_lines, document_kinds, products, ai_extractions, company_memory; queue
// documents.extract; uses counterparties, workspaces, audit.
// Why: ADR-011 Модули и собственост на данните. INV-156: the table products and the routes listProducts, createProduct,
// getNextProductCode, getProduct and updateProduct of the registry (DocumentsService, by the rules of the contract of
// INV-150), and documentsQueries for the other modules: getProduct and listProductsByIds (the products of the lines of
// an issued document, for invoicing). INV-119: the reference table document_kinds (the kinds of documents with the code
// of the VAT journals) and documentsQueries.getDocumentKind. INV-219: the tables documents and document_lines for the
// documents a company issues: IssuedDocumentsService writes a draft with its lines, marks it issued and gives it its
// PDF, each in the transaction of module invoicing, which decides what is written; documentsQueries.getIssuedDocument,
// listIssuedDocuments, issuedDocumentsTotals and getIssueDate read them. After „Издай“ the triggers of migration 0038
// keep the document and its lines. INV-226: a draft keeps the number written in it (requested_number, migration 0039).
// The other tables and the queue come with their tasks.
// Import it only through this file.
export { DocumentsModule } from './documents.module.js';
export { DocumentsService } from './documents.service.js';
export { IssuedDocumentsService } from './issued-documents.service.js';
export type { IssuedDraft, IssuedMark } from './issued-documents.service.js';
export type { IssuedDocument } from './documents.queries.js';
export * as documentsQueries from './documents.queries.js';
