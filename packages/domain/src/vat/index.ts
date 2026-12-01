// vat (domain area 3, ADR-002 §2): VAT rules. So far the identifiers a company is checked by in VIES: the ЕИК with its
// check digit and the Bulgarian VAT number, BG plus the ЕИК (INV-82). Pure: no database and no network.
// The two functions live in packages/shared (INV-132), so the web, the api and the schemas of the contract check one
// way; this area gives them to the code of the domain and the api under their old names.
export { isValidEik, vatNumberOf } from '@invoicely/shared';
