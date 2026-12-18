import type { BasisKind, DocumentKind } from '@invoicely/shared';

// The VAT treatments of a sale: the codes of the rows of the reference table vat_treatments, in the
// order a form offers them: the two rates, then the supplies without VAT by their kind (docs/research/prodazhba-bez-dds.md),
// then the four `sale_other_*`, one of each kind, whose basis is the text the person writes on the document. The row carries the rate, the ground and the cells; which kind of document may carry which
// treatment is a rule, kept here and not in a column.
export const SALES_TREATMENT_CODES = [
  'sale_standard_20',
  'sale_reduced_9',
  'sale_icd_goods',
  'sale_export_goods',
  'sale_zero_passengers',
  'sale_zero_freight',
  'sale_zero_ships_aircraft',
  'sale_zero_non_union_goods',
  'sale_zero_work_on_exported_goods',
  'sale_zero_intermediary',
  'sale_zero_import_services',
  'sale_eu_services',
  'sale_non_eu_services',
  'sale_exempt_health',
  'sale_exempt_social',
  'sale_exempt_education',
  'sale_exempt_culture',
  'sale_exempt_nonprofit',
  'sale_exempt_land_buildings',
  'sale_exempt_housing_rent',
  'sale_exempt_credit',
  'sale_exempt_financial',
  'sale_exempt_insurance',
  'sale_exempt_gambling',
  'sale_exempt_postal',
  'sale_exempt_without_credit',
  'sale_reverse_waste',
  'sale_reverse_grain',
  'sale_other_zero',
  'sale_other_abroad',
  'sale_other_exempt',
  'sale_other_reverse',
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
  'sale_zero_passengers',
  'sale_zero_freight',
  'sale_zero_ships_aircraft',
  'sale_zero_non_union_goods',
  'sale_zero_work_on_exported_goods',
  'sale_zero_intermediary',
  'sale_zero_import_services',
  'sale_eu_services',
  'sale_non_eu_services',
  'sale_exempt_health',
  'sale_exempt_social',
  'sale_exempt_education',
  'sale_exempt_culture',
  'sale_exempt_nonprofit',
  'sale_exempt_land_buildings',
  'sale_exempt_housing_rent',
  'sale_exempt_credit',
  'sale_exempt_financial',
  'sale_exempt_insurance',
  'sale_exempt_gambling',
  'sale_exempt_postal',
  'sale_exempt_without_credit',
  'sale_reverse_waste',
  'sale_reverse_grain',
  'sale_other_zero',
  'sale_other_abroad',
  'sale_other_exempt',
  'sale_other_reverse',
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

// The cell of the VAT return a supply without VAT writes its base in, by kind (ППЗДДС, Приложение № 13): 14 a zero
// rate of глава трета, 15 an intra-community supply, 16 the other zero rates (чл. 140, 146, 173), 17 a service with
// its place in another member state (чл. 21, ал. 2), 18 a place of supply outside the country (чл. 69, ал. 2), 19 an
// exempt supply, 11 a reverse charge in the country (чл. 163а), which writes its base without a tax.
const KIND_OF_CELL: Readonly<Record<number, BasisKind>> = { 14: 'zero', 15: 'zero', 16: 'zero', 17: 'abroad', 18: 'abroad', 19: 'exempt', 11: 'reverse' };

// The kind of a sale without VAT, by the cell of its base; null for a sale with a rate above zero and for one that
// writes nothing in the VAT return (a company that is not registered).
export function basisKindOf(treatment: { readonly rateBp: number | null; readonly cells: { readonly base?: number; readonly vat?: number } }): BasisKind | null {
  if (treatment.rateBp !== null && treatment.rateBp > 0) return null;
  const base = treatment.cells.base;
  return base === undefined ? null : (KIND_OF_CELL[base] ?? null);
}
