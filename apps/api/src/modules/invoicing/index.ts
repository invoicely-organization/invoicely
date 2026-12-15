// The numbering is checked by issued_numbers, never by the PDFs: the PDF is drawn from the snapshots at each click, and
// the queue keeps only an archive copy.
export { InvoicingModule } from './invoicing.module.js';
export { InvoicingService } from './invoicing.service.js';
export * as invoicingQueries from './invoicing.queries.js';
export type { LastIssuedNumber } from './invoicing.queries.js';
