// invoicing (L1): owns number_sequences, issued_numbers; uses workspaces, audit, counterparties, documents.
// Why: ADR-011 Модули и собственост на данните. INV-162: the number sequences of a company (ADR-009): the routes
// listSequences and setSequenceStartNumber of the registry (the start number is set once, above every number the
// sequence knows), InvoicingService.takeNumber for the issuing of a document (the next number, taken in the transaction
// of the issuing with UPDATE ... RETURNING), and invoicingQueries for the other modules: getSequence and lastIssued
// (the largest number of a sequence and its document). Import it only through this file.
export { InvoicingModule } from './invoicing.module.js';
export { InvoicingService } from './invoicing.service.js';
export * as invoicingQueries from './invoicing.queries.js';
export type { LastIssuedNumber } from './invoicing.queries.js';
