// A VAT treatment in an answer carries what an e-invoice asks of it and whom it is for. The row is „Услуга за фирма
// от ЕС, обратно начисляване“ of the table of the spec „Фактура за продажба“.
import { describe, expect, test } from 'vitest';
import { vatTreatmentSchema } from './reference.ts';

const EU_SERVICES = {
  id: '019b5c11-0000-7000-8000-000000000105',
  code: 'sale_eu_services',
  title: 'Без ДДС: услуга за фирма от ЕС',
  vatRateBp: null,
  legalBasis: 'чл. 21, ал. 2 ЗДДС, обратно начисляване',
  basisKind: 'abroad',
  freeBasis: false,
  requiresVatNumber: true,
  viesKind: 'services',
  vatCategory: 'AE',
  exemptionReasonCode: 'VATEX-EU-AE',
  counterpartyTypes: ['eu_company'],
  startsFor: ['eu_company'],
};

describe('vatTreatmentSchema', () => {
  test('the reverse charge for a company of the EU: category AE, the code VATEX-EU-AE, for a company of the EU', () => {
    expect(vatTreatmentSchema.parse(EU_SERVICES)).toEqual(EU_SERVICES);
  });

  test('a rate has the category S and no code of a reason', () => {
    const standard = { ...EU_SERVICES, vatRateBp: 2000, legalBasis: null, basisKind: null, vatCategory: 'S', exemptionReasonCode: null };
    expect(vatTreatmentSchema.safeParse(standard).success).toBe(true);
  });

  test('a category that is not of EN 16931, a code that is not of VATEX and a kind of counterparty that is not one are refused', () => {
    expect(vatTreatmentSchema.safeParse({ ...EU_SERVICES, vatCategory: 'X' }).success).toBe(false);
    expect(vatTreatmentSchema.safeParse({ ...EU_SERVICES, exemptionReasonCode: 'чл. 21' }).success).toBe(false);
    expect(vatTreatmentSchema.safeParse({ ...EU_SERVICES, counterpartyTypes: ['company'] }).success).toBe(false);
  });
});
