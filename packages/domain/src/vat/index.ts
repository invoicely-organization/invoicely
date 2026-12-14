// vat (domain area 3, ADR-002 §2): VAT rules. The identifiers a company is checked by in VIES: the ЕИК with its check
// digit and the Bulgarian VAT number, BG plus the ЕИК (INV-82). The two functions live in packages/shared (INV-132), so
// the web, the api and the schemas of the contract check one way; this area gives them to the code of the domain and
// the api under their old names. INV-119: which VAT treatments a kind of sale document may carry and whether a company
// is registered for VAT on a date (sales-treatments.ts). INV-219: the sums of an issued invoice, the term of 5 days for
// issuing it, its VAT month and the data of its issuer and its recipient (invoice.ts). Pure: no database and no network.
export { isValidEik, vatNumberOf } from '@invoicely/shared';
export {
  isVatRegisteredOn,
  SALES_TREATMENT_CODES,
  salesTreatmentCodes,
  type SalesTreatmentCode,
  type VatRegistration,
} from './sales-treatments.ts';
export {
  INVOICE_TERM_DAYS,
  invoiceAccountingPeriod,
  invoiceTotals,
  invoiceVatPeriod,
  lateInvoiceDays,
  missingIssuerInvoiceData,
  missingRecipientInvoiceData,
  type InvoiceLineInput,
  type IssuerInvoiceData,
  type IssuerInvoiceField,
  type InvoiceTotals,
  type LineSums,
  type RecipientInvoiceData,
  type RecipientInvoiceField,
  type TreatmentSums,
} from './invoice.ts';
