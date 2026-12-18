// vat: VAT rules. The identifiers a company is checked by in VIES: the ЕИК with its check digit and the Bulgarian VAT
// number, BG plus the ЕИК. The two functions live in packages/shared, so the web, the api and the schemas of the
// contract check one way; this area gives them to the code of the domain and the api under their old names. Which VAT
// treatments a kind of sale document may carry and whether a company is registered for VAT on a date
// (sales-treatments.ts). The sums of an issued invoice, the term of 5 days for issuing it, its VAT month and the data of
// its issuer and its recipient (invoice.ts). Which treatments a line may carry for which kind of counterparty, what a
// line starts with and what stops „Издай“ in the VAT of the lines (counterparty-treatments.ts). Pure: no database and
// no network.
export { isValidEik, vatNumberOf } from '@invoicely/shared';
export {
  defaultTreatment,
  lineTreatmentsFor,
  treatmentProblems,
  treatmentsFor,
  type CounterpartyTreatment,
  type TreatmentLine,
  type TreatmentProblem,
  type TreatmentProblemCode,
} from './counterparty-treatments.ts';
export {
  basisKindOf,
  isVatRegisteredOn,
  SALES_TREATMENT_CODES,
  salesTreatmentCodes,
  type SalesTreatmentCode,
  type VatRegistration,
} from './sales-treatments.ts';
export {
  INVOICE_TERM_DAYS,
  invoiceAccountingPeriod,
  invoiceEuroTotals,
  invoiceTotals,
  invoiceVatPeriod,
  lateInvoiceDays,
  missingIssuerInvoiceData,
  vatNumberWithoutRegistrationDate,
  missingRecipientInvoiceData,
  type EuroTotals,
  type InvoiceLineInput,
  type IssuerInvoiceData,
  type IssuerInvoiceField,
  type InvoiceTotals,
  type LineSums,
  type RecipientInvoiceData,
  type RecipientInvoiceField,
  type TreatmentSums,
} from './invoice.ts';
