import {
  type DocumentKind,
  VALIDATION_FAILED_MESSAGE,
  type VatTreatment,
  vatTreatmentsQuerySchema,
} from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mock of GET /companies/{companyId}/vat-treatments: the sale treatments of the task, for a VAT-registered
// company, so without `sale_not_registered`. Made-up ids; the codes, titles, rates and grounds are those of the task.

const INVOICE_AND_NOTES: readonly DocumentKind[] = ['invoice', 'debit_note', 'credit_note'];
const WITH_REPORT: readonly DocumentKind[] = [...INVOICE_AND_NOTES, 'sales_report'];

interface MockTreatment extends Omit<VatTreatment, 'vatCategory' | 'exemptionReasonCode' | 'counterpartyTypes' | 'startsFor' | 'basisKind' | 'freeBasis'> {
  readonly documentKinds: readonly DocumentKind[];
  // Only for a company without VAT registration (ЗДДС чл. 113, ал. 9).
  readonly notRegisteredOnly: boolean;
}

const TREATMENTS: readonly MockTreatment[] = [
  {
    id: '0193d0a1-0001-7a00-8000-000000000001',
    code: 'sale_standard_20',
    title: '20%',
    vatRateBp: 2000,
    legalBasis: null,
    requiresVatNumber: false,
    viesKind: null,
    documentKinds: WITH_REPORT,
    notRegisteredOnly: false,
  },
  {
    id: '0193d0a1-0002-7a00-8000-000000000002',
    code: 'sale_reduced_9',
    title: '9%',
    vatRateBp: 900,
    legalBasis: null,
    requiresVatNumber: false,
    viesKind: null,
    documentKinds: WITH_REPORT,
    notRegisteredOnly: false,
  },
  {
    id: '0193d0a1-0003-7a00-8000-000000000003',
    code: 'sale_icd_goods',
    title: '0%: вътреобщностна доставка на стоки',
    vatRateBp: 0,
    legalBasis: 'чл. 53, ал. 1 във връзка с чл. 7 ЗДДС',
    requiresVatNumber: true,
    viesKind: 'goods',
    documentKinds: INVOICE_AND_NOTES,
    notRegisteredOnly: false,
  },
  {
    id: '0193d0a1-0004-7a00-8000-000000000004',
    code: 'sale_export_goods',
    title: '0%: износ на стоки извън ЕС',
    vatRateBp: 0,
    legalBasis: 'чл. 28 ЗДДС',
    requiresVatNumber: false,
    viesKind: null,
    documentKinds: INVOICE_AND_NOTES,
    notRegisteredOnly: false,
  },
  {
    id: '0193d0a1-0005-7a00-8000-000000000005',
    code: 'sale_eu_services',
    title: 'Без ДДС: услуга за фирма от ЕС',
    vatRateBp: null,
    legalBasis: 'чл. 21, ал. 2 ЗДДС, обратно начисляване',
    requiresVatNumber: true,
    viesKind: 'services',
    documentKinds: INVOICE_AND_NOTES,
    notRegisteredOnly: false,
  },
  {
    id: '0193d0a1-0006-7a00-8000-000000000006',
    code: 'sale_non_eu_services',
    title: 'Без ДДС: услуга за клиент извън ЕС',
    vatRateBp: null,
    legalBasis: 'чл. 21, ал. 2 ЗДДС',
    requiresVatNumber: false,
    viesKind: null,
    documentKinds: INVOICE_AND_NOTES,
    notRegisteredOnly: false,
  },
  {
    id: '0193d0a1-0007-7a00-8000-000000000007',
    code: 'sale_exempt_housing_rent',
    title: 'Освободена: наем на жилище на физическо лице',
    vatRateBp: null,
    legalBasis: 'чл. 45, ал. 4 ЗДДС',
    requiresVatNumber: false,
    viesKind: null,
    documentKinds: WITH_REPORT,
    notRegisteredOnly: false,
  },
  {
    id: '0193d0a1-0008-7a00-8000-000000000008',
    code: 'sale_exempt_land_buildings',
    title: 'Освободена: земя и стари сгради',
    vatRateBp: null,
    legalBasis: 'чл. 45, ал. 1 и 3 ЗДДС',
    requiresVatNumber: false,
    viesKind: null,
    documentKinds: INVOICE_AND_NOTES,
    notRegisteredOnly: false,
  },
  {
    id: '0193d0a1-000c-7a00-8000-00000000000c',
    code: 'sale_exempt_health',
    title: 'Освободена: здравни услуги',
    vatRateBp: null,
    legalBasis: 'чл. 39 ЗДДС',
    requiresVatNumber: false,
    viesKind: null,
    documentKinds: INVOICE_AND_NOTES,
    notRegisteredOnly: false,
  },
  {
    id: '0193d0a1-000d-7a00-8000-00000000000d',
    code: 'sale_other_exempt',
    title: 'Освободена: друго основание',
    vatRateBp: null,
    legalBasis: null,
    requiresVatNumber: false,
    viesKind: null,
    documentKinds: INVOICE_AND_NOTES,
    notRegisteredOnly: false,
  },
  {
    id: '0193d0a1-0009-7a00-8000-000000000009',
    code: 'sale_not_registered',
    title: 'Без ДДС: фирмата не е регистрирана по ДДС',
    vatRateBp: null,
    legalBasis: 'чл. 113, ал. 9 ЗДДС',
    requiresVatNumber: false,
    viesKind: null,
    documentKinds: INVOICE_AND_NOTES,
    notRegisteredOnly: true,
  },
  {
    id: '0193d0a1-000a-7a00-8000-00000000000a',
    code: 'self_supply_goods',
    title: '20%: стока за лични нужди',
    vatRateBp: 2000,
    legalBasis: 'чл. 6, ал. 3 ЗДДС',
    requiresVatNumber: false,
    viesKind: null,
    documentKinds: ['protocol_117'],
    notRegisteredOnly: false,
  },
  {
    id: '0193d0a1-000b-7a00-8000-00000000000b',
    code: 'self_supply_services',
    title: '20%: услуга за лични нужди',
    vatRateBp: 2000,
    legalBasis: 'чл. 9, ал. 3 ЗДДС',
    requiresVatNumber: false,
    viesKind: null,
    documentKinds: ['protocol_117'],
    notRegisteredOnly: false,
  },
];

// What an e-invoice asks of a treatment and whom it is for, by code, as the reference table has them: the VAT category
// of EN 16931, the code of the reason by VATEX, the kinds of counterparty a line may carry it for and those whose new
// line starts with it.
const ALL: VatTreatment['counterpartyTypes'] = ['bg_company', 'eu_company', 'non_eu_company', 'person'];
type ForCounterparty = Pick<VatTreatment, 'vatCategory' | 'exemptionReasonCode' | 'counterpartyTypes' | 'startsFor'>;
const NOT_FOR_A_COUNTERPARTY: ForCounterparty = { vatCategory: null, exemptionReasonCode: null, counterpartyTypes: [], startsFor: [] };
const FOR_COUNTERPARTY: Readonly<Partial<Record<string, ForCounterparty>>> = {
  sale_standard_20: { vatCategory: 'S', exemptionReasonCode: null, counterpartyTypes: ALL, startsFor: ['bg_company', 'person'] },
  sale_reduced_9: { vatCategory: 'S', exemptionReasonCode: null, counterpartyTypes: ALL, startsFor: [] },
  sale_icd_goods: { vatCategory: 'K', exemptionReasonCode: 'VATEX-EU-IC', counterpartyTypes: ['eu_company'], startsFor: [] },
  sale_export_goods: { vatCategory: 'G', exemptionReasonCode: 'VATEX-EU-G', counterpartyTypes: ['non_eu_company'], startsFor: [] },
  sale_eu_services: { vatCategory: 'AE', exemptionReasonCode: 'VATEX-EU-AE', counterpartyTypes: ['eu_company'], startsFor: ['eu_company'] },
  sale_non_eu_services: { vatCategory: 'O', exemptionReasonCode: 'VATEX-EU-O', counterpartyTypes: ['non_eu_company'], startsFor: ['non_eu_company'] },
  sale_exempt_housing_rent: { vatCategory: 'E', exemptionReasonCode: null, counterpartyTypes: ['person'], startsFor: [] },
  sale_exempt_land_buildings: { vatCategory: 'E', exemptionReasonCode: null, counterpartyTypes: ALL, startsFor: [] },
  sale_not_registered: { vatCategory: 'O', exemptionReasonCode: null, counterpartyTypes: ALL, startsFor: [] },
  sale_exempt_health: { vatCategory: 'E', exemptionReasonCode: null, counterpartyTypes: ALL, startsFor: [] },
  sale_other_exempt: { vatCategory: 'E', exemptionReasonCode: null, counterpartyTypes: ALL, startsFor: [] },
};

// The kind of a supply without VAT by its code, as the api reads it from the cell of the base (basisKindOf of
// packages/domain): none for a rate and for a company that is not registered.
const BASIS_KIND: Readonly<Partial<Record<string, VatTreatment['basisKind']>>> = {
  sale_icd_goods: 'zero',
  sale_export_goods: 'zero',
  sale_eu_services: 'abroad',
  sale_non_eu_services: 'abroad',
  sale_exempt_housing_rent: 'exempt',
  sale_exempt_land_buildings: 'exempt',
  sale_exempt_health: 'exempt',
  sale_other_exempt: 'exempt',
};

function answerOf(t: MockTreatment): VatTreatment {
  return {
    id: t.id,
    code: t.code,
    title: t.title,
    vatRateBp: t.vatRateBp,
    legalBasis: t.legalBasis,
    basisKind: BASIS_KIND[t.code] ?? null,
    freeBasis: BASIS_KIND[t.code] !== undefined && t.legalBasis === null,
    requiresVatNumber: t.requiresVatNumber,
    viesKind: t.viesKind,
    ...(FOR_COUNTERPARTY[t.code] ?? NOT_FOR_A_COUNTERPARTY),
  };
}

// The five treatments of a line by rate of an expense, the same for every kind of document. Made-up ids.
const expenseTreatment = (n: number, code: string, title: string, vatRateBp: number | null): VatTreatment => ({
  id: `0193d0a1-010${n}-7a00-8000-00000000010${n}`,
  code,
  title,
  vatRateBp,
  vatCategory: null,
  exemptionReasonCode: null,
  legalBasis: null,
  basisKind: null,
  freeBasis: false,
  requiresVatNumber: false,
  viesKind: null,
  counterpartyTypes: [],
  startsFor: [],
});
const EXPENSE_TREATMENTS: readonly VatTreatment[] = [
  expenseTreatment(1, 'expense_standard_20', '20%', 2000),
  expenseTreatment(2, 'expense_reduced_9', '9%', 900),
  expenseTreatment(3, 'expense_zero_0', '0%', 0),
  expenseTreatment(4, 'expense_reverse_charge', 'Обратно начисляване', null),
  expenseTreatment(5, 'expense_no_vat', 'Без ДДС', null),
];

export const vatTreatmentsHandlers = [
  http.get('*/api/v1/companies/:companyId/vat-treatments', ({ request }) => {
    const query = Object.fromEntries(new URL(request.url).searchParams);
    const parsed = vatTreatmentsQuerySchema.safeParse(query);
    if (!parsed.success) {
      return HttpResponse.json({ error: { code: 'VALIDATION_FAILED', message: VALIDATION_FAILED_MESSAGE } }, { status: 400 });
    }
    const { documentKind } = parsed.data;
    if (parsed.data.direction === 'expense') return HttpResponse.json({ items: EXPENSE_TREATMENTS, nextCursor: null });
    const items = TREATMENTS.filter((t) => !t.notRegisteredOnly && t.documentKinds.includes(documentKind)).map(answerOf);
    return HttpResponse.json({ items, nextCursor: null });
  }),
];
