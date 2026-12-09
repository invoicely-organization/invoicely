// INV-226 К6: a client outside the EU starts the lines with „Без ДДС: услуга за клиент извън ЕС“ in place of 20%, a
// company of the EU with a VAT number with „Без ДДС: услуга за фирма от ЕС“; anyone else with the first one, 20%.
import { expect, test } from 'vitest';
import type { VatTreatment } from '../../services/vat-treatments';
import { lineTreatmentOf, partyKindOf } from './invoice-party-vat';

function treatment(code: string, title: string): VatTreatment {
  return { id: code, code, title, vatRateBp: null, legalBasis: null, requiresVatNumber: false, viesKind: null };
}

const TREATMENTS: readonly VatTreatment[] = [
  treatment('sale_standard_20', '20%'),
  treatment('sale_export_goods', '0%: износ на стоки извън ЕС'),
  treatment('sale_eu_services', 'Без ДДС: услуга за фирма от ЕС'),
  treatment('sale_non_eu_services', 'Без ДДС: услуга за клиент извън ЕС'),
];

test('К6: a company outside the EU starts the lines with „Без ДДС: услуга за клиент извън ЕС“', () => {
  expect(lineTreatmentOf(TREATMENTS, partyKindOf('non_eu_company', null))?.title).toBe('Без ДДС: услуга за клиент извън ЕС');
});

test('К6: a company of the EU with a VAT number starts them with „Без ДДС: услуга за фирма от ЕС“; without one with 20%', () => {
  expect(lineTreatmentOf(TREATMENTS, partyKindOf('eu_company', 'DE999000138'))?.title).toBe('Без ДДС: услуга за фирма от ЕС');
  expect(lineTreatmentOf(TREATMENTS, partyKindOf('eu_company', null))?.title).toBe('20%');
});

test('К6: a Bulgarian company and a person start them with the first treatment of the date, 20%', () => {
  expect(lineTreatmentOf(TREATMENTS, partyKindOf('bg_company', 'BG999000113'))?.title).toBe('20%');
  expect(lineTreatmentOf(TREATMENTS, partyKindOf('person', null))?.title).toBe('20%');
});

test('К6: a date without the treatment of the client falls back to the first one', () => {
  expect(lineTreatmentOf(TREATMENTS.slice(0, 1), 'non_eu')?.title).toBe('20%');
});
