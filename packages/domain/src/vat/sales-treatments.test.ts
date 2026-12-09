// INV-119 "API: справочните данни за продажбите": which VAT treatments a kind of document may carry, and whether the
// company is registered for VAT on the date. Written from the task (К3 to К6) and from the table of INV-115 ("В кой
// документ"), not from the code. The route and the database are tested in e2e/scenarios/inv119-spravochni-prodazhbi.spec.ts.
import { describe, expect, test } from 'vitest';
import { isVatRegisteredOn, SALES_TREATMENT_CODES, salesTreatmentCodes } from './index.js';

// INV-115, the table of the treatments, column "В кой документ": "фактура, известие" with or without "отчет".
const FOR_INVOICE = [
  'sale_standard_20',
  'sale_reduced_9',
  'sale_icd_goods',
  'sale_export_goods',
  'sale_eu_services',
  'sale_non_eu_services',
  'sale_exempt_housing_rent',
  'sale_exempt_land_buildings',
];

const FIRMA_A = { vatRegisteredFrom: '2024-03-01', vatDeregisteredAt: null }; // К3: "ДДС регистрация от 01.03.2024"
const FIRMA_B = { vatRegisteredFrom: null, vatDeregisteredAt: null }; // К4: "без ДДС регистрация"

describe('salesTreatmentCodes', () => {
  test('К3: a VAT-registered company gets for an invoice the eight treatments of an invoice, without sale_not_registered', () => {
    const codes = salesTreatmentCodes('invoice', true);
    expect(codes).toEqual(FOR_INVOICE); // К3: "осем третирания"
    expect(codes).not.toContain('sale_not_registered');
  });

  test('К3: a debit note and a credit note carry what an invoice carries', () => {
    expect(salesTreatmentCodes('debit_note', true)).toEqual(FOR_INVOICE); // INV-115: "фактура, известие"
    expect(salesTreatmentCodes('credit_note', true)).toEqual(FOR_INVOICE);
  });

  test('К4: a company without VAT registration gets for an invoice and a note only sale_not_registered', () => {
    for (const kind of ['invoice', 'debit_note', 'credit_note'] as const) {
      expect(salesTreatmentCodes(kind, false), kind).toEqual(['sale_not_registered']); // К4; "Какво правим" т. 3
    }
  });

  test('К6: protocol_117 gives the two self supplies to a registered company and nothing to one that is not', () => {
    expect(salesTreatmentCodes('protocol_117', true)).toEqual(['self_supply_goods', 'self_supply_services']); // К6
    expect(salesTreatmentCodes('protocol_117', false)).toEqual([]); // К6: "Фирма Б празен списък"
  });

  test('К6: sales_report gives sale_standard_20, sale_reduced_9 and sale_exempt_housing_rent, and nothing without registration', () => {
    expect(salesTreatmentCodes('sales_report', true)).toEqual(['sale_standard_20', 'sale_reduced_9', 'sale_exempt_housing_rent']); // К6
    expect(salesTreatmentCodes('sales_report', false)).toEqual([]); // "Какво правим" т. 3: "за протокол и отчет празен списък"
  });

  test('a kind of document that is not a sale carries no sale treatment', () => {
    for (const kind of ['customs_declaration', 'other', 'receipt'] as const) {
      expect(salesTreatmentCodes(kind, true), kind).toEqual([]);
      expect(salesTreatmentCodes(kind, false), kind).toEqual([]);
    }
  });

  test('К1: the eleven codes of the table of INV-115, each allowed for at least one kind of document', () => {
    expect(SALES_TREATMENT_CODES).toEqual([...FOR_INVOICE, 'sale_not_registered', 'self_supply_goods', 'self_supply_services']);
    const reachable = new Set(
      (['invoice', 'protocol_117', 'sales_report'] as const).flatMap((kind) => [...salesTreatmentCodes(kind, true), ...salesTreatmentCodes(kind, false)]),
    );
    expect([...reachable].sort()).toEqual([...SALES_TREATMENT_CODES].sort());
  });
});

describe('isVatRegisteredOn', () => {
  test('К3, К4: Фирма А is registered on 01.12.2026, Фирма Б is not', () => {
    expect(isVatRegisteredOn(FIRMA_A, '2026-12-01')).toBe(true);
    expect(isVatRegisteredOn(FIRMA_B, '2026-12-01')).toBe(false);
  });

  test('К5: a registration from 01.12.2026 does not count on 30.11.2026 and counts on 01.12.2026', () => {
    const company = { vatRegisteredFrom: '2026-12-01', vatDeregisteredAt: null };
    expect(isVatRegisteredOn(company, '2026-11-30')).toBe(false); // К5
    expect(isVatRegisteredOn(company, '2026-12-01')).toBe(true); // К5
  });

  test('a registration that ended counts up to its last day', () => {
    const company = { vatRegisteredFrom: '2024-03-01', vatDeregisteredAt: '2026-10-15' }; // ADR-003 §3 `vat_deregistered_at`
    expect(isVatRegisteredOn(company, '2026-10-15')).toBe(true);
    expect(isVatRegisteredOn(company, '2026-10-16')).toBe(false);
  });
});
