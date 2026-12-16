import type { DocumentKind } from '@invoicely/shared';

// The VAT treatments of a sale: the codes of the rows of the reference table vat_treatments, in the
// order a form offers them. The row carries the rate, the ground and the cells; which kind of document may carry which
// treatment is a rule, kept here and not in a column.
export const SALES_TREATMENT_CODES = [
  'sale_standard_20',
  'sale_reduced_9',
  'sale_icd_goods',
  'sale_export_goods',
  'sale_eu_services',
  'sale_non_eu_services',
  'sale_exempt_housing_rent',
  'sale_exempt_land_buildings',
  'sale_not_registered',
  'self_supply_goods',
  'self_supply_services',
] as const;
export type SalesTreatmentCode = (typeof SALES_TREATMENT_CODES)[number];

// The only treatment of a company that is not registered for VAT: it charges no tax and prints the ground of ЗДДС
// чл. 113, ал. 9 on the invoice.
const NOT_REGISTERED: SalesTreatmentCode = 'sale_not_registered';

// An invoice and its notes (ЗДДС чл. 113, чл. 115) carry every supply to a client; a proforma offers what the invoice
// by it will carry.
const INVOICE_AND_NOTES: readonly SalesTreatmentCode[] = [
  'sale_standard_20',
  'sale_reduced_9',
  'sale_icd_goods',
  'sale_export_goods',
  'sale_eu_services',
  'sale_non_eu_services',
  'sale_exempt_housing_rent',
  'sale_exempt_land_buildings',
];

// What a registered company may put in each kind of document. The report of ЗДДС чл. 119 gathers the sales without an
// invoice, which are sales to people in the country; the protocol of чл. 117 charges the tax of a supply to oneself
// (чл. 6, ал. 3 and чл. 9, ал. 3). A kind without a line here is not a sale.
const BY_DOCUMENT_KIND: Readonly<Partial<Record<DocumentKind, readonly SalesTreatmentCode[]>>> = {
  invoice: INVOICE_AND_NOTES,
  debit_note: INVOICE_AND_NOTES,
  credit_note: INVOICE_AND_NOTES,
  proforma: INVOICE_AND_NOTES,
  sales_report: ['sale_standard_20', 'sale_reduced_9', 'sale_exempt_housing_rent'],
  protocol_117: ['self_supply_goods', 'self_supply_services'],
};

// The treatments a document of this kind may carry, for a company that is or is not registered for VAT on the date of
// the document. Without a registration an invoice, a note and a proforma carry only `sale_not_registered`; a protocol and a report
// are documents of a registered company, so they carry nothing.
export function salesTreatmentCodes(documentKind: DocumentKind, vatRegistered: boolean): readonly SalesTreatmentCode[] {
  const registered = BY_DOCUMENT_KIND[documentKind] ?? [];
  if (vatRegistered) return registered;
  return registered === INVOICE_AND_NOTES ? [NOT_REGISTERED] : [];
}

// The VAT registration of a company: from which day, and its last day when it ended.
export interface VatRegistration {
  readonly vatRegisteredFrom: string | null;
  readonly vatDeregisteredAt: string | null;
}

// Whether the company is registered for VAT on `date` ('YYYY-MM-DD'): from the day of the registration to its last day.
export function isVatRegisteredOn(registration: VatRegistration, date: string): boolean {
  const { vatRegisteredFrom: from, vatDeregisteredAt: to } = registration;
  return from !== null && from <= date && (to === null || to >= date);
}
