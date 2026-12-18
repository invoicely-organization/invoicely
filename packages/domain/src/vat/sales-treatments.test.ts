// Which VAT treatments a kind of document may carry, and whether the company is registered for VAT on the date.
// Written from the agreed table of the treatments (column "В кой документ"), not from the code.
import { describe, expect, test } from 'vitest';
import { basisKindOf, isVatRegisteredOn, SALES_TREATMENT_CODES, salesTreatmentCodes } from './index.js';

// The table of the treatments, column "В кой документ": "фактура, известие" with or without "отчет".
const FOR_INVOICE = [
  'sale_standard_20',
  'sale_reduced_9',
  'sale_icd_goods',
  'sale_export_goods',
  // The supplies without VAT of docs/research/prodazhba-bez-dds.md, by kind, and one free basis of each kind.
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

const FIRMA_A = { vatRegisteredFrom: '2024-03-01', vatDeregisteredAt: null }; // "ДДС регистрация от 01.03.2024"
const FIRMA_B = { vatRegisteredFrom: null, vatDeregisteredAt: null }; // "без ДДС регистрация"

describe('salesTreatmentCodes', () => {
  test('a VAT-registered company gets for an invoice the treatments of an invoice, without sale_not_registered', () => {
    const codes = salesTreatmentCodes('invoice', true);
    expect(codes).toEqual(FOR_INVOICE);
    expect(codes).not.toContain('sale_not_registered');
  });

  test('a debit note and a credit note carry what an invoice carries', () => {
    expect(salesTreatmentCodes('debit_note', true)).toEqual(FOR_INVOICE); // "фактура, известие"
    expect(salesTreatmentCodes('credit_note', true)).toEqual(FOR_INVOICE);
    // A proforma offers what the invoice by it will carry.
    expect(salesTreatmentCodes('proforma', true)).toEqual(FOR_INVOICE);
    expect(salesTreatmentCodes('proforma', false)).toEqual(['sale_not_registered']);
  });

  test('a company without VAT registration gets for an invoice and a note only sale_not_registered', () => {
    for (const kind of ['invoice', 'debit_note', 'credit_note'] as const) {
      expect(salesTreatmentCodes(kind, false), kind).toEqual(['sale_not_registered']);
    }
  });

  test('protocol_117 gives the two self supplies to a registered company and nothing to one that is not', () => {
    expect(salesTreatmentCodes('protocol_117', true)).toEqual(['self_supply_goods', 'self_supply_services']);
    expect(salesTreatmentCodes('protocol_117', false)).toEqual([]); // the company without VAT registration gets an empty list
  });

  test('sales_report gives sale_standard_20, sale_reduced_9 and sale_exempt_housing_rent, and nothing without registration', () => {
    expect(salesTreatmentCodes('sales_report', true)).toEqual(['sale_standard_20', 'sale_reduced_9', 'sale_exempt_housing_rent']);
    expect(salesTreatmentCodes('sales_report', false)).toEqual([]); // "Какво правим" т. 3: "за протокол и отчет празен списък"
  });

  test('a kind of document that is not a sale carries no sale treatment', () => {
    for (const kind of ['customs_declaration', 'other', 'receipt'] as const) {
      expect(salesTreatmentCodes(kind, true), kind).toEqual([]);
      expect(salesTreatmentCodes(kind, false), kind).toEqual([]);
    }
  });

  test('the codes of the table of the treatments, each allowed for at least one kind of document', () => {
    expect(SALES_TREATMENT_CODES).toEqual([...FOR_INVOICE, 'sale_not_registered', 'self_supply_goods', 'self_supply_services']);
    const reachable = new Set(
      (['invoice', 'protocol_117', 'sales_report'] as const).flatMap((kind) => [...salesTreatmentCodes(kind, true), ...salesTreatmentCodes(kind, false)]),
    );
    expect([...reachable].sort()).toEqual([...SALES_TREATMENT_CODES].sort());
  });
});

describe('isVatRegisteredOn', () => {
  test('Фирма А is registered on 01.12.2026, Фирма Б is not', () => {
    expect(isVatRegisteredOn(FIRMA_A, '2026-12-01')).toBe(true);
    expect(isVatRegisteredOn(FIRMA_B, '2026-12-01')).toBe(false);
  });

  test('a registration from 01.12.2026 does not count on 30.11.2026 and counts on 01.12.2026', () => {
    const company = { vatRegisteredFrom: '2026-12-01', vatDeregisteredAt: null };
    expect(isVatRegisteredOn(company, '2026-11-30')).toBe(false);
    expect(isVatRegisteredOn(company, '2026-12-01')).toBe(true);
  });

  test('a registration that ended counts up to its last day', () => {
    const company = { vatRegisteredFrom: '2024-03-01', vatDeregisteredAt: '2026-10-15' }; // `vat_deregistered_at`
    expect(isVatRegisteredOn(company, '2026-10-15')).toBe(true);
    expect(isVatRegisteredOn(company, '2026-10-16')).toBe(false);
  });
});

describe('basisKindOf', () => {
  test('the cell of the base gives the kind of a supply without VAT', () => {
    expect(basisKindOf({ rateBp: 0, cells: { base: 14 } })).toBe('zero'); // износ, глава трета
    expect(basisKindOf({ rateBp: 0, cells: { base: 15 } })).toBe('zero'); // ВОД
    expect(basisKindOf({ rateBp: null, cells: { base: 17 } })).toBe('abroad'); // услуга за фирма от ЕС
    expect(basisKindOf({ rateBp: null, cells: { base: 18 } })).toBe('abroad');
    expect(basisKindOf({ rateBp: null, cells: { base: 19 } })).toBe('exempt');
    expect(basisKindOf({ rateBp: null, cells: { base: 11 } })).toBe('reverse'); // чл. 163а: основа в клетка 11 без данък
  });

  test('a supply with a rate, and one of a company that is not registered, has no kind', () => {
    expect(basisKindOf({ rateBp: 2000, cells: { base: 11, vat: 21 } })).toBeNull();
    expect(basisKindOf({ rateBp: 900, cells: { base: 13, vat: 24 } })).toBeNull();
    expect(basisKindOf({ rateBp: null, cells: {} })).toBeNull();
  });
});
