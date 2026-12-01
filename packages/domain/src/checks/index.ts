// checks (ADR-002 §2; ADR-010): the checks as pure functions that return findings. So far the check of the company's
// own data (INV-84); every later stage adds its checks here. Pure: no database and no network.
export { FINDING_SOURCES } from './check.js';
export type { Check, FindingDraft, FindingSeverity, FindingSource } from './check.js';
export { COMPANY_MISSING_INVOICE_DATA, companyMissingInvoiceData } from './company-missing-invoice-data.js';
export type {
  CompanyInvoiceData,
  CompanyInvoiceField,
  CompanyMissingInvoiceDataInput,
  MissingInvoiceDataDetails,
} from './company-missing-invoice-data.js';
