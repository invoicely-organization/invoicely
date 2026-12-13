// The money tests of an invoice (invoice-values.ts): „Фактура №“, the VAT of the lines by the client, the rows of the VAT
// under „Общо“, and the kind of product a typed line becomes.
import { describe, expect, test } from 'vitest';
import type { VatTreatment } from '../../services/vat-treatments';
import { initialNumber, lineTreatmentOf, numberStateOf, numberToIssue, numberingOf, partyKindOf, productKindOfLine, vatRowLabel, type InvoiceNumbering } from './invoice-values';

describe('„Фактура №“', () => {
  // INV-226 К12–К16: what „Фактура №“ says for what is written in it, by the sequence of the invoices of the company.
  // Фирма А ЕООД has no invoice (the suggestion 0000000001), then its last invoice is 0000000032.
  const FIRST: InvoiceNumbering = { started: false, lastNumber: null, nextNumber: null, suggested: '0000000001' };
  const AFTER_32: InvoiceNumbering = { started: true, lastNumber: '0000000032', nextNumber: '0000000033', suggested: null };

  test('К12: before the first invoice the field is empty, shows the suggestion, and „Издай“ takes it', () => {
    expect(initialNumber(FIRST)).toBe('');
    expect(numberStateOf(FIRST, '')).toEqual({ kind: 'first', suggested: '0000000001' });
    expect(numberToIssue(FIRST, '')).toBe('0000000001');
  });

  test('К13: 32 on the first invoice will be 0000000032, with no warning', () => {
    expect(numberStateOf(FIRST, '32')).toEqual({ kind: 'ok', number: '0000000032' });
    expect(numberToIssue(FIRST, '32')).toBe('0000000032');
  });

  test('К14: after 0000000032 the field of a new invoice holds 0000000033, and it may be changed', () => {
    expect(initialNumber(AFTER_32)).toBe('0000000033');
    expect(numberStateOf(AFTER_32, '0000000033')).toMatchObject({ kind: 'ok', number: '0000000033' });
    expect(numberStateOf(AFTER_32, '')).toEqual({ kind: 'ok', number: '0000000033' });
    expect(numberToIssue(AFTER_32, '')).toBe('0000000033');
  });

  test('К15: 30, 32 and 0000000032 after 0000000032 are refused with „Номерът трябва да е след последния издаден 0000000032“', () => {
    for (const typed of ['30', '32', '0000000032']) {
      expect(numberStateOf(AFTER_32, typed)).toEqual({ kind: 'refused', message: 'Номерът трябва да е след последния издаден 0000000032' });
    }
  });

  test('К16: 40 after 0000000032 leaves out 0000000033 to 0000000039, and „Върни“ gives 0000000033; 33 has no warning', () => {
    expect(numberStateOf(AFTER_32, '40')).toEqual({ kind: 'skip', number: '0000000040', from: '0000000033', to: '0000000039', next: '0000000033' });
    expect(numberToIssue(AFTER_32, '40')).toBe('0000000040');
    expect(numberStateOf(AFTER_32, '33').kind).toBe('ok');
  });

  test('К12: a number that is not 1 to 10 digits above 0 is left to the rule of the contract', () => {
    for (const typed of ['0', 'abc', '12345678901']) expect(numberStateOf(AFTER_32, typed)).toEqual({ kind: 'invalid' });
  });

  test('К12, К14: the sequence as the api gives it: not started, or started with its next number', () => {
    const base = { kind: 'invoice' as const, lastIssueDate: null, version: 1 };
    expect(numberingOf({ ...base, startNumberSetAt: null, lastNumber: null, nextNumber: null, suggestedStartNumber: '0000000001' })).toEqual(FIRST);
    expect(
      numberingOf({ ...base, startNumberSetAt: '2026-11-30T08:00:00Z', lastNumber: '0000000032', nextNumber: '0000000033', suggestedStartNumber: null }),
    ).toEqual(AFTER_32);
  });
});

describe('the VAT of the lines by the client', () => {
  // INV-226 К6: a client outside the EU starts the lines with „Без ДДС: услуга за клиент извън ЕС“ in place of 20%, a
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
});

describe('the rows of the VAT under „Общо“', () => {
  // INV-226 К6: the rows of the VAT under „Общо“. A supply without VAT is named by its ground, as the task writes it:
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

  test('К6: a service to a client outside the EU is „Без ДДС, чл. 21, ал. 2 ЗДДС“', () => {
    expect(vatRowLabel(row('Без ДДС: услуга за клиент извън ЕС', null, 'чл. 21, ал. 2 ЗДДС'))).toBe('Без ДДС, чл. 21, ал. 2 ЗДДС');
  });

  test('К6: the rate of 20% stays „ДДС 20%“', () => {
    expect(vatRowLabel(row('20%', 2000, null))).toBe('ДДС 20%');
  });

  test('a supply at 0% keeps its rate in the name: „ДДС 0%: износ на стоки извън ЕС“', () => {
    expect(vatRowLabel(row('0%: износ на стоки извън ЕС', 0, 'чл. 28 ЗДДС'))).toBe('ДДС 0%: износ на стоки извън ЕС');
  });
});

// INV-226 К10: a line typed with no product becomes a product of „Продукти и услуги“ when the invoice is issued. A
// product is goods or a service (the contract of INV-150); the task leaves which one to the line, so: its VAT says it
// when it names it (the export of goods, a service abroad), else a unit of time is a service and any other unit goods.
describe('К10: the kind of the product a typed line becomes', () => {
  test('К10: „Разработка на софтуер“ by the hour is a service', () => {
    expect(productKindOfLine({ unitCode: 'HUR' }, { code: 'sale_standard_20' })).toBe('service');
  });

  test('К10: by the day, the month or the year it is a service too', () => {
    for (const unitCode of ['DAY', 'MON', 'ANN'] as const) expect(productKindOfLine({ unitCode }, { code: 'sale_standard_20' }), unitCode).toBe('service');
  });

  test('К10: by the piece or the kilo at 20% it is goods', () => {
    expect(productKindOfLine({ unitCode: 'H87' }, { code: 'sale_standard_20' })).toBe('goods');
    expect(productKindOfLine({ unitCode: 'KGM' }, undefined)).toBe('goods');
  });

  test('К6: „0%: износ на стоки извън ЕС“ is goods, whatever the unit', () => {
    expect(productKindOfLine({ unitCode: 'HUR' }, { code: 'sale_export_goods' })).toBe('goods');
  });

  test('К6: a service to a business in or out of the EU is a service, whatever the unit', () => {
    expect(productKindOfLine({ unitCode: 'H87' }, { code: 'sale_eu_services' })).toBe('service');
    expect(productKindOfLine({ unitCode: 'H87' }, { code: 'sale_non_eu_services' })).toBe('service');
  });
});
