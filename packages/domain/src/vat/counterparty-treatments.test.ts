// Which VAT treatment a line may carry for which counterparty, what a line starts with, what a change of the
// counterparty does to the lines, and what stops „Издай“. The treatments are the rows of the table of the spec
// „Фактура за продажба“ (раздел „ДДС на реда: ставка или основание“), written here by hand; the worlds are the ones of the
// prototype: Алфа Софт ООД (България), Nordwind Logistik GmbH (Германия), Acme Corp. (САЩ), Иван Георгиев (лице).
import type { CounterpartyType } from '@invoicely/shared';
import { describe, expect, test } from 'vitest';
import { defaultTreatment, lineTreatmentsFor, treatmentProblems, treatmentsFor, type CounterpartyTreatment } from './index.ts';

const ALL: readonly CounterpartyType[] = ['bg_company', 'eu_company', 'non_eu_company', 'person'];
const row = (code: string, counterpartyTypes: readonly CounterpartyType[], requiresVatNumber = false): CounterpartyTreatment => ({
  id: `id-${code}`,
  code,
  counterpartyTypes,
  requiresVatNumber,
});

const S20 = row('sale_standard_20', ALL);
const S9 = row('sale_reduced_9', ALL);
const ICD = row('sale_icd_goods', ['eu_company'], true);
const EXPORT = row('sale_export_goods', ['non_eu_company']);
const EU_SERVICES = row('sale_eu_services', ['eu_company'], true);
const NON_EU_SERVICES = row('sale_non_eu_services', ['non_eu_company']);
const RENT = row('sale_exempt_housing_rent', ['person']);
const LAND = row('sale_exempt_land_buildings', ALL);
const NOT_REGISTERED = row('sale_not_registered', ALL);

// What a registered company may put in an invoice, in the order of the form.
const REGISTERED = [S20, S9, ICD, EXPORT, EU_SERVICES, NON_EU_SERVICES, RENT, LAND];
const codes = (treatments: readonly CounterpartyTreatment[]): string[] => treatments.map((t) => t.code);

describe('the choice of the VAT of a line shows only the treatments for the kind of the counterparty', () => {
  test('a company of Bulgaria: the two rates and the exempt supply of land and buildings', () => {
    expect(codes(treatmentsFor(REGISTERED, 'bg_company'))).toEqual(['sale_standard_20', 'sale_reduced_9', 'sale_exempt_land_buildings']);
  });

  test('a company of the EU also gets the intra-community supply and the reverse charge', () => {
    expect(codes(treatmentsFor(REGISTERED, 'eu_company'))).toEqual(['sale_standard_20', 'sale_reduced_9', 'sale_icd_goods', 'sale_eu_services', 'sale_exempt_land_buildings']);
  });

  test('a company outside the EU also gets the export and the service outside the EU', () => {
    expect(codes(treatmentsFor(REGISTERED, 'non_eu_company'))).toEqual(['sale_standard_20', 'sale_reduced_9', 'sale_export_goods', 'sale_non_eu_services', 'sale_exempt_land_buildings']);
  });

  test('a person also gets the rent of a home', () => {
    expect(codes(treatmentsFor(REGISTERED, 'person'))).toEqual(['sale_standard_20', 'sale_reduced_9', 'sale_exempt_housing_rent', 'sale_exempt_land_buildings']);
  });

  test('before a counterparty is chosen the choice is the one of a company of Bulgaria', () => {
    expect(treatmentsFor(REGISTERED, null)).toEqual(treatmentsFor(REGISTERED, 'bg_company'));
  });
});

describe('the treatment a new line starts with', () => {
  test('20% for a company of Bulgaria, a person and before a counterparty is chosen', () => {
    expect(defaultTreatment(REGISTERED, 'bg_company')).toBe(S20);
    expect(defaultTreatment(REGISTERED, 'person')).toBe(S20);
    expect(defaultTreatment(REGISTERED, null)).toBe(S20);
  });

  test('the service with a reverse charge for a company of the EU, the service outside the EU for one outside it', () => {
    expect(defaultTreatment(REGISTERED, 'eu_company')).toBe(EU_SERVICES);
    expect(defaultTreatment(REGISTERED, 'non_eu_company')).toBe(NON_EU_SERVICES);
  });

  test('a company that is not registered for VAT has one treatment, whoever the counterparty is', () => {
    for (const type of ALL) expect(defaultTreatment([NOT_REGISTERED], type), type).toBe(NOT_REGISTERED);
  });

  test('no treatment to offer: none', () => {
    expect(defaultTreatment([], 'bg_company')).toBeUndefined();
  });
});

describe('a change of the counterparty moves the lines to what is for the new one', () => {
  test('Nordwind Logistik GmbH chosen: the untouched line goes from 20% to the reverse charge, the line written at 20% stays', () => {
    const lines = [
      { vatTreatmentId: S20.id, untouched: false },
      { vatTreatmentId: S20.id, untouched: true },
    ];
    expect(lineTreatmentsFor(lines, REGISTERED, 'eu_company')).toEqual([S20.id, EU_SERVICES.id]);
  });

  test('Acme Corp. in place of Nordwind: the intra-community supply is not for it and becomes the service outside the EU', () => {
    const lines = [
      { vatTreatmentId: ICD.id, untouched: false },
      { vatTreatmentId: S9.id, untouched: false },
    ];
    expect(lineTreatmentsFor(lines, REGISTERED, 'non_eu_company')).toEqual([NON_EU_SERVICES.id, S9.id]);
  });

  test('Алфа Софт ООД in place of Acme: the export and the untouched line go back to 20%', () => {
    const lines = [
      { vatTreatmentId: EXPORT.id, untouched: false },
      { vatTreatmentId: NON_EU_SERVICES.id, untouched: true },
    ];
    expect(lineTreatmentsFor(lines, REGISTERED, 'bg_company')).toEqual([S20.id, S20.id]);
  });

  test('a written line with a treatment the document may not carry at all keeps it, to be refused; an untouched one starts again', () => {
    const lines = [
      { vatTreatmentId: 'id-of-another-date', untouched: false },
      { vatTreatmentId: 'id-of-another-date', untouched: true },
    ];
    expect(lineTreatmentsFor(lines, REGISTERED, 'bg_company')).toEqual(['id-of-another-date', S20.id]);
  });

  test('a company that is not registered keeps its one treatment on every line', () => {
    const lines = [
      { vatTreatmentId: NOT_REGISTERED.id, untouched: false },
      { vatTreatmentId: NOT_REGISTERED.id, untouched: true },
    ];
    expect(lineTreatmentsFor(lines, [NOT_REGISTERED], 'eu_company')).toEqual([NOT_REGISTERED.id, NOT_REGISTERED.id]);
  });
});

describe('what stops „Издай“ in the VAT of the lines', () => {
  const NORDWIND = { type: 'eu_company', vatNumber: 'DE811234567' } as const;
  const NORDWIND_NO_VAT = { type: 'eu_company', vatNumber: null } as const;

  test('an intra-community supply and a reverse charge to a counterparty with a VAT number: nothing', () => {
    expect(treatmentProblems([ICD.id, EU_SERVICES.id, S20.id], REGISTERED, NORDWIND)).toEqual([]);
  });

  test('to a counterparty without a VAT number: each such line, by its place; the line at 20% is fine', () => {
    expect(treatmentProblems([S20.id, ICD.id, EU_SERVICES.id], REGISTERED, NORDWIND_NO_VAT)).toEqual([
      { line: 1, code: 'VAT_NUMBER_REQUIRED', treatment: ICD },
      { line: 2, code: 'VAT_NUMBER_REQUIRED', treatment: EU_SERVICES },
    ]);
  });

  test('a VAT number of spaces is no VAT number', () => {
    expect(treatmentProblems([ICD.id], REGISTERED, { type: 'eu_company', vatNumber: '  ' })).toEqual([{ line: 0, code: 'VAT_NUMBER_REQUIRED', treatment: ICD }]);
  });

  test('a treatment that is not for the kind of the counterparty: the export to Алфа Софт ООД', () => {
    expect(treatmentProblems([EXPORT.id, S20.id], REGISTERED, { type: 'bg_company', vatNumber: 'BG175074752' })).toEqual([
      { line: 0, code: 'NOT_FOR_COUNTERPARTY', treatment: EXPORT },
    ]);
  });

  test('a line whose treatment the document may not carry is not this rule’s to name', () => {
    expect(treatmentProblems(['id-unknown'], REGISTERED, NORDWIND)).toEqual([]);
  });
});
