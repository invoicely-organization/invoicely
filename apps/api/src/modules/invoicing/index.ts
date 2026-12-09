// invoicing (L1): owns number_sequences, issued_numbers; queue invoicing.pdf; uses workspaces, audit, counterparties,
// documents and the modules of L0 (chart, companies, files).
// Why: ADR-011 Модули и собственост на данните. INV-162: the number sequences of a company (ADR-009): the routes
// listSequences and setSequenceStartNumber of the registry (the start number is set once, above every number the
// sequence knows), InvoicingService.takeNumber for the issuing of a document (the next number, taken in the transaction
// of the issuing with UPDATE ... RETURNING), and invoicingQueries for the other modules: getSequence and lastIssued
// (the largest number of a sequence and its document). INV-219: the issued invoices (IssuedInvoicesService): the routes
// listIssuedInvoices, createIssuedInvoice, previewIssuedInvoice, getIssuedInvoice, updateIssuedInvoice, issueInvoice and
// getIssuedInvoicePdf of the registry. A draft is saved as it is; „Издай“ checks it, takes the next number under the
// lock of the sequence, writes the snapshots of the two sides and, where Storage is set up, sends the job invoicing.pdf,
// all in one transaction. INV-228: getIssuedInvoicePdf draws the PDF with pdfkit (invoice-pdf.ts) at the click from the
// snapshots and answers it; the handler of the queue (InvoicingJobs) keeps only the archive copy through module files.
// The numbering is checked by issued_numbers, never by the PDFs (ADR-009). The rows are documents and document_lines
// of module documents, written through its IssuedDocumentsService; the sums come from packages/domain (money, vat). INV-226: a draft keeps the number written in it, and „Издай“ takes
// it through InvoicingService.takeIssueNumber only forward (ADR-009 §4 since 09.12.2026); the first invoice starts the
// sequence; a sequence answers the date of issue of its last number. Import it only through this file.
export { InvoicingModule } from './invoicing.module.js';
export { InvoicingService } from './invoicing.service.js';
export * as invoicingQueries from './invoicing.queries.js';
export type { LastIssuedNumber } from './invoicing.queries.js';
