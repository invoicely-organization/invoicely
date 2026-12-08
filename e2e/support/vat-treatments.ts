// INV-119 "API: справочните данни за продажбите (видове документи и ДДС третирания)": helpers for its tests. The rows
// are the tables of the task and of INV-115, which it names for the codes, titles, rates and grounds.
//
// Contract these tests assume (INV-115, packages/shared/src/api/reference.ts; ADR-003 §4; ADR-006 §2):
// - GET /api/v1/companies/{companyId}/vat-treatments?documentKind=&date= -> 200 { items, nextCursor: null }, in the
//   order of the table of INV-115.
// - Tables app.document_kinds (code, title, direction, nap_doc_type_code) and app.vat_treatments (code, title,
//   legal_basis, rate_bp, credit, cells, requires_protocol_117, requires_vat_number, vies_kind, saft_tax_code), each
//   with the common columns of a reference table. `direction` is incoming, outgoing or both; `cells` is a JSON object
//   with the cell of the base (`base`) and of the tax (`vat`), empty when the row writes nothing in the VAT return.
import type * as ChartQueriesFile from '../../apps/api/src/modules/chart/chart.queries.ts';
import type * as DocumentsQueriesFile from '../../apps/api/src/modules/documents/documents.queries.ts';
import { call, type Answer } from './companies';
import { query } from './db';
import { apiBuild } from './sequences';

export interface VatTreatmentAnswer {
  id: string;
  code: string;
  title: string;
  vatRateBp: number | null;
  legalBasis: string | null;
  requiresVatNumber: boolean;
  viesKind: 'goods' | 'services' | null;
}

// INV-115, the table of the treatments: what the route answers for each code (without the id).
export const TREATMENTS: Readonly<Record<string, Omit<VatTreatmentAnswer, 'id' | 'code'>>> = {
  sale_standard_20: { title: '20%', vatRateBp: 2000, legalBasis: null, requiresVatNumber: false, viesKind: null },
  sale_reduced_9: { title: '9%', vatRateBp: 900, legalBasis: null, requiresVatNumber: false, viesKind: null },
  sale_icd_goods: { title: '0%: вътреобщностна доставка на стоки', vatRateBp: 0, legalBasis: 'чл. 53, ал. 1 във връзка с чл. 7 ЗДДС', requiresVatNumber: true, viesKind: 'goods' },
  sale_export_goods: { title: '0%: износ на стоки извън ЕС', vatRateBp: 0, legalBasis: 'чл. 28 ЗДДС', requiresVatNumber: false, viesKind: null },
  sale_eu_services: { title: 'Без ДДС: услуга за фирма от ЕС', vatRateBp: null, legalBasis: 'чл. 21, ал. 2 ЗДДС, обратно начисляване', requiresVatNumber: true, viesKind: 'services' },
  sale_non_eu_services: { title: 'Без ДДС: услуга за клиент извън ЕС', vatRateBp: null, legalBasis: 'чл. 21, ал. 2 ЗДДС', requiresVatNumber: false, viesKind: null },
  sale_exempt_housing_rent: { title: 'Освободена: наем на жилище на физическо лице', vatRateBp: null, legalBasis: 'чл. 45, ал. 4 ЗДДС', requiresVatNumber: false, viesKind: null },
  sale_exempt_land_buildings: { title: 'Освободена: земя и стари сгради', vatRateBp: null, legalBasis: 'чл. 45, ал. 1 и 3 ЗДДС', requiresVatNumber: false, viesKind: null },
  sale_not_registered: { title: 'Без ДДС: фирмата не е регистрирана по ДДС', vatRateBp: null, legalBasis: 'чл. 113, ал. 9 ЗДДС', requiresVatNumber: false, viesKind: null },
  self_supply_goods: { title: '20%: стока за лични нужди', vatRateBp: 2000, legalBasis: 'чл. 6, ал. 3 ЗДДС', requiresVatNumber: false, viesKind: null },
  self_supply_services: { title: '20%: услуга за лични нужди', vatRateBp: 2000, legalBasis: 'чл. 9, ал. 3 ЗДДС', requiresVatNumber: false, viesKind: null },
};

// INV-115, "В кой документ": the eight treatments of an invoice for a company registered for VAT (К3).
export const FOR_INVOICE = [
  'sale_standard_20', 'sale_reduced_9', 'sale_icd_goods', 'sale_export_goods', 'sale_eu_services', 'sale_non_eu_services',
  'sale_exempt_housing_rent', 'sale_exempt_land_buildings',
] as const;

// INV-119 "Какво правим" т. 2: the cell of the base and of the tax in the VAT return, by code.
export const CELLS: Readonly<Record<string, { base?: number; vat?: number }>> = {
  sale_standard_20: { base: 11, vat: 21 },
  sale_reduced_9: { base: 13, vat: 24 },
  sale_icd_goods: { base: 15 },
  sale_export_goods: { base: 14 },
  sale_eu_services: { base: 17 },
  sale_non_eu_services: { base: 18 },
  sale_exempt_housing_rent: { base: 19 },
  sale_exempt_land_buildings: { base: 19 },
  sale_not_registered: {},
  self_supply_goods: { base: 11, vat: 23 },
  self_supply_services: { base: 11, vat: 23 },
};

// INV-119 "Какво правим" т. 1: code, title, direction, the code by ППЗДДС.
export const DOCUMENT_KIND_ROWS = [
  { code: 'invoice', title: 'Фактура', direction: 'both', napDocTypeCode: '01' },
  { code: 'debit_note', title: 'Дебитно известие', direction: 'both', napDocTypeCode: '02' },
  { code: 'credit_note', title: 'Кредитно известие', direction: 'both', napDocTypeCode: '03' },
  { code: 'protocol_117', title: 'Протокол по чл. 117', direction: 'outgoing', napDocTypeCode: '09' },
  { code: 'sales_report', title: 'Отчет за продажбите', direction: 'outgoing', napDocTypeCode: '81' },
  { code: 'customs_declaration', title: 'Митническа декларация', direction: 'incoming', napDocTypeCode: '07' },
  { code: 'other', title: 'Друг документ', direction: 'incoming', napDocTypeCode: '09' },
] as const;

export function getVatTreatments(token: string, companyId: string, params: Record<string, string>): Promise<Answer> {
  const search = new URLSearchParams(params).toString();
  return call(token, 'GET', `/companies/${companyId}/vat-treatments${search === '' ? '' : `?${search}`}`);
}

export function treatmentsOf(a: Answer): VatTreatmentAnswer[] {
  return (a.body as { items?: VatTreatmentAnswer[] } | null)?.items ?? [];
}

export const codesOf = (a: Answer): string[] => treatmentsOf(a).map((t) => t.code);

// The database ------------------------------------------------------------------------------------------------------

export interface VatTreatmentRow {
  id: string;
  code: string;
  title: string;
  legalBasis: string | null;
  rateBp: number | null;
  credit: string;
  cells: { base?: number; vat?: number };
  requiresProtocol117: boolean;
  requiresVatNumber: boolean;
  viesKind: string | null;
  saftTaxCode: string | null;
  version: number;
  validFrom: string;
  validTo: string | null;
}

export function vatTreatmentRows(): Promise<VatTreatmentRow[]> {
  return query<VatTreatmentRow>(
    `select id::text as id, code, title, legal_basis as "legalBasis", rate_bp as "rateBp", credit, cells,
            requires_protocol_117 as "requiresProtocol117", requires_vat_number as "requiresVatNumber",
            vies_kind as "viesKind", saft_tax_code as "saftTaxCode", version, valid_from::text as "validFrom",
            valid_to::text as "validTo"
       from app.vat_treatments order by code`,
  );
}

export interface DocumentKindRow {
  code: string;
  title: string;
  direction: string;
  napDocTypeCode: string;
  version: number;
  validFrom: string;
  validTo: string | null;
}

export function documentKindRows(): Promise<DocumentKindRow[]> {
  return query<DocumentKindRow>(
    `select code, title, direction, nap_doc_type_code as "napDocTypeCode", version, valid_from::text as "validFrom",
            valid_to::text as "validTo"
       from app.document_kinds order by code`,
  );
}

// The queries of chart and documents for the other modules, as a module of the api holds them: from the build of the
// code of the PR the stack runs (their files reach common/db, whose decorators Playwright does not read from the source).
export const chartQueries = (): typeof ChartQueriesFile => apiBuild<typeof ChartQueriesFile>('modules/chart/chart.queries.js');
export const documentsQueries = (): typeof DocumentsQueriesFile => apiBuild<typeof DocumentsQueriesFile>('modules/documents/documents.queries.js');
