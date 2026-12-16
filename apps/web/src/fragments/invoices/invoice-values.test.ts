// The money tests of an invoice (invoice-values.ts): „Фактура №“, the VAT of the lines by the client, the rows of the VAT
// under „Общо“, and the kind of product a typed line becomes.
import { describe, expect, test } from 'vitest';
import type { VatTreatment } from '../../services/vat-treatments';
import { draftOf, lineTreatmentOf, newDraftOf, newInvoiceValues, partyKindOf, productKindOfLine, showsFirstNumberHint, vatRowLabel } from './invoice-values';

describe('„Фактура №“', () => {
  // A draft has its number from the start (ADR-0001): „Нова фактура“ makes the draft at once, with no number written,
  // and the api gives it the next one; the form then sends the number as it is written in it.
  test('„Нова фактура“ makes a draft of today with no number, no counterparty and no lines', () => {
    expect(newDraftOf('2026-12-16', 'account-1')).toEqual({
      counterpartyId: null,
      number: null,
      issueDate: '2026-12-16',
      taxEventDate: '2026-12-16',
      dueDate: null,
      currency: 'EUR',
      bankAccountId: 'account-1',
      note: null,
      lines: [],
    });
  });

  test('the form sends the number as it is written, without the spaces around it', () => {
    const values = { ...newInvoiceValues('2026-12-16', null, '0000000031', 'treatment-20'), number: ' 0000004311 ' };
    expect(draftOf(values).number).toBe('0000004311');
  });

  test('the first draft of an empty sequence says the company may go on from another program, until its number is changed', () => {
    expect(showsFirstNumberHint({ number: '0000000001', startsSequence: true }, '0000000001')).toBe(true);
    expect(showsFirstNumberHint({ number: '0000000001', startsSequence: true }, '0000004311')).toBe(false);
    expect(showsFirstNumberHint({ number: '0000000031', startsSequence: false }, '0000000031')).toBe(false);
  });
});

describe('the VAT of the lines by the client', () => {
  // A client outside the EU starts the lines with „Без ДДС: услуга за клиент извън ЕС“ in place of 20%, a
  // company of the EU with a VAT number with „Без ДДС: услуга за фирма от ЕС“; anyone else with the first one, 20%.
  function treatment(code: string, title: string): VatTreatment {
    return { id: code, code, title, vatRateBp: null, legalBasis: null, requiresVatNumber: false, viesKind: null };
  }

  const TREATMENTS: readonly VatTreatment[] = [
    treatment('sale_standard_20', '20%'),
    treatment('sale_export_goods', '0%: износ на стоки извън ЕС'),
    treatment('sale_eu_services', 'Без ДДС: услуга за фирма от ЕС'),
    treatment('sale_non_eu_services', 'Без ДДС: услуга за клиент извън ЕС'),
  ];

  test('A company outside the EU starts the lines with „Без ДДС: услуга за клиент извън ЕС“', () => {
    expect(lineTreatmentOf(TREATMENTS, partyKindOf('non_eu_company', null))?.title).toBe('Без ДДС: услуга за клиент извън ЕС');
  });

  test('A company of the EU with a VAT number starts them with „Без ДДС: услуга за фирма от ЕС“; without one with 20%', () => {
    expect(lineTreatmentOf(TREATMENTS, partyKindOf('eu_company', 'DE999000138'))?.title).toBe('Без ДДС: услуга за фирма от ЕС');
    expect(lineTreatmentOf(TREATMENTS, partyKindOf('eu_company', null))?.title).toBe('20%');
  });

  test('A Bulgarian company and a person start them with the first treatment of the date, 20%', () => {
    expect(lineTreatmentOf(TREATMENTS, partyKindOf('bg_company', 'BG999000113'))?.title).toBe('20%');
    expect(lineTreatmentOf(TREATMENTS, partyKindOf('person', null))?.title).toBe('20%');
  });

  test('A date without the treatment of the client falls back to the first one', () => {
    expect(lineTreatmentOf(TREATMENTS.slice(0, 1), 'non_eu')?.title).toBe('20%');
  });
});

describe('the rows of the VAT under „Общо“', () => {
  // The rows of the VAT under „Общо“. A supply without VAT is named by its ground, as the task writes it:
  // „Без ДДС, чл. 21, ал. 2 ЗДДС“ in place of „ДДС 20%“. The titles and grounds are those of the reference table
  // vat_treatments (packages/db/reference/vat_treatments.json).
  const row = (title: string, vatRateBp: number | null, legalBasis: string | null) => ({
    vatTreatmentId: '019a0000-0000-7000-8000-000000000020',
    title,
    vatRateBp,
    legalBasis,
    netCents: 100_000,
    vatCents: 0,
  });

  test('A service to a client outside the EU is „Без ДДС, чл. 21, ал. 2 ЗДДС“', () => {
    expect(vatRowLabel(row('Без ДДС: услуга за клиент извън ЕС', null, 'чл. 21, ал. 2 ЗДДС'))).toBe('Без ДДС, чл. 21, ал. 2 ЗДДС');
  });

  test('The rate of 20% stays „ДДС 20%“', () => {
    expect(vatRowLabel(row('20%', 2000, null))).toBe('ДДС 20%');
  });

  test('a supply at 0% keeps its rate in the name: „ДДС 0%: износ на стоки извън ЕС“', () => {
    expect(vatRowLabel(row('0%: износ на стоки извън ЕС', 0, 'чл. 28 ЗДДС'))).toBe('ДДС 0%: износ на стоки извън ЕС');
  });
});

// A line typed with no product becomes a product of „Продукти и услуги“ when the invoice is issued. A
// product is goods or a service (the contract of products); the task leaves which one to the line, so: its VAT says it
// when it names it (the export of goods, a service abroad), else a unit of time is a service and any other unit goods.
describe('The kind of the product a typed line becomes', () => {
  test('„Разработка на софтуер“ by the hour is a service', () => {
    expect(productKindOfLine({ unitCode: 'HUR' }, { code: 'sale_standard_20' })).toBe('service');
  });

  test('By the day, the month or the year it is a service too', () => {
    for (const unitCode of ['DAY', 'MON', 'ANN'] as const) expect(productKindOfLine({ unitCode }, { code: 'sale_standard_20' }), unitCode).toBe('service');
  });

  test('By the piece or the kilo at 20% it is goods', () => {
    expect(productKindOfLine({ unitCode: 'H87' }, { code: 'sale_standard_20' })).toBe('goods');
    expect(productKindOfLine({ unitCode: 'KGM' }, undefined)).toBe('goods');
  });

  test('„0%: износ на стоки извън ЕС“ is goods, whatever the unit', () => {
    expect(productKindOfLine({ unitCode: 'HUR' }, { code: 'sale_export_goods' })).toBe('goods');
  });

  test('A service to a business in or out of the EU is a service, whatever the unit', () => {
    expect(productKindOfLine({ unitCode: 'H87' }, { code: 'sale_eu_services' })).toBe('service');
    expect(productKindOfLine({ unitCode: 'H87' }, { code: 'sale_non_eu_services' })).toBe('service');
  });
});
