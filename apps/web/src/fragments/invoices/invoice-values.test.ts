// The money tests of an invoice (invoice-values.ts): „Фактура №“, the VAT of the lines by the client, the rows of the sums
// under the lines, and the kind of product a typed line becomes.
import { describe, expect, test } from 'vitest';
import type { VatTreatment } from '../../services/vat-treatments';
import {
  emptyLine,
  groundsOf,
  initialNumber,
  lineTreatmentOf,
  linesForCounterparty,
  numberStateOf,
  numberToIssue,
  numberingOf,
  productKindOfLine,
  totalsRowsOf,
  treatmentsFor,
  type InvoiceNumbering,
  type TotalsRow,
} from './invoice-values';

describe('„Фактура №“', () => {
  // What „Фактура №“ says for what is written in it, by the sequence of the invoices of the company.
  // Фирма А ЕООД has no invoice (the suggestion 0000000001), then its last invoice is 0000000032.
  const FIRST: InvoiceNumbering = { started: false, lastNumber: null, nextNumber: null, suggested: '0000000001' };
  const AFTER_32: InvoiceNumbering = { started: true, lastNumber: '0000000032', nextNumber: '0000000033', suggested: null };

  test('Before the first invoice the field is empty, shows the suggestion, and „Издай“ takes it', () => {
    expect(initialNumber(FIRST)).toBe('');
    expect(numberStateOf(FIRST, '')).toEqual({ kind: 'first', suggested: '0000000001' });
    expect(numberToIssue(FIRST, '')).toBe('0000000001');
  });

  test('32 on the first invoice will be 0000000032, with no warning', () => {
    expect(numberStateOf(FIRST, '32')).toEqual({ kind: 'ok', number: '0000000032' });
    expect(numberToIssue(FIRST, '32')).toBe('0000000032');
  });

  test('After 0000000032 the field of a new invoice holds 0000000033, and it may be changed', () => {
    expect(initialNumber(AFTER_32)).toBe('0000000033');
    expect(numberStateOf(AFTER_32, '0000000033')).toMatchObject({ kind: 'ok', number: '0000000033' });
    expect(numberStateOf(AFTER_32, '')).toEqual({ kind: 'ok', number: '0000000033' });
    expect(numberToIssue(AFTER_32, '')).toBe('0000000033');
  });

  test('30, 32 and 0000000032 after 0000000032 are refused with „Номерът трябва да е след последния издаден 0000000032“', () => {
    for (const typed of ['30', '32', '0000000032']) {
      expect(numberStateOf(AFTER_32, typed)).toEqual({ kind: 'refused', message: 'Номерът трябва да е след последния издаден 0000000032' });
    }
  });

  test('40 after 0000000032 leaves out 0000000033 to 0000000039, and „Върни“ gives 0000000033; 33 has no warning', () => {
    expect(numberStateOf(AFTER_32, '40')).toEqual({ kind: 'skip', number: '0000000040', from: '0000000033', to: '0000000039', next: '0000000033' });
    expect(numberToIssue(AFTER_32, '40')).toBe('0000000040');
    expect(numberStateOf(AFTER_32, '33').kind).toBe('ok');
  });

  test('A number that is not 1 to 10 digits above 0 is left to the rule of the contract', () => {
    for (const typed of ['0', 'abc', '12345678901']) expect(numberStateOf(AFTER_32, typed)).toEqual({ kind: 'invalid' });
  });

  test('The sequence as the api gives it: not started, or started with its next number', () => {
    const base = { kind: 'invoice' as const, lastIssueDate: null, version: 1 };
    expect(numberingOf({ ...base, startNumberSetAt: null, lastNumber: null, nextNumber: null, suggestedStartNumber: '0000000001' })).toEqual(FIRST);
    expect(
      numberingOf({ ...base, startNumberSetAt: '2026-11-30T08:00:00Z', lastNumber: '0000000032', nextNumber: '0000000033', suggestedStartNumber: null }),
    ).toEqual(AFTER_32);
  });
});

describe('the VAT of the lines by the client', () => {
  // The treatments as the api gives them to a company registered for VAT (the table of the spec „Фактура за продажба“):
  // for which kinds of counterparty each is (`counterpartyTypes`) and whose new line starts with it (`startsFor`).
  const ALL = ['bg_company', 'eu_company', 'non_eu_company', 'person'] as const;
  function treatment(code: string, title: string, counterpartyTypes: VatTreatment['counterpartyTypes'], startsFor: VatTreatment['startsFor'] = []): VatTreatment {
    return { id: code, code, title, vatRateBp: null, legalBasis: null, requiresVatNumber: false, viesKind: null, vatCategory: null, exemptionReasonCode: null, counterpartyTypes, startsFor };
  }

  const TREATMENTS: readonly VatTreatment[] = [
    treatment('sale_standard_20', '20%', [...ALL], ['bg_company', 'person']),
    treatment('sale_reduced_9', '9%', [...ALL]),
    treatment('sale_icd_goods', '0%: вътреобщностна доставка на стоки', ['eu_company']),
    treatment('sale_export_goods', '0%: износ на стоки извън ЕС', ['non_eu_company']),
    treatment('sale_eu_services', 'Без ДДС: услуга за фирма от ЕС', ['eu_company'], ['eu_company']),
    treatment('sale_non_eu_services', 'Без ДДС: услуга за клиент извън ЕС', ['non_eu_company'], ['non_eu_company']),
  ];
  const titles = (treatments: readonly VatTreatment[]): string[] => treatments.map((t) => t.title);

  test('The choice of the VAT shows only the treatments for the kind of the counterparty', () => {
    expect(titles(treatmentsFor(TREATMENTS, 'bg_company'))).toEqual(['20%', '9%']);
    expect(titles(treatmentsFor(TREATMENTS, 'eu_company'))).toEqual(['20%', '9%', '0%: вътреобщностна доставка на стоки', 'Без ДДС: услуга за фирма от ЕС']);
    expect(titles(treatmentsFor(TREATMENTS, 'non_eu_company'))).toEqual(['20%', '9%', '0%: износ на стоки извън ЕС', 'Без ДДС: услуга за клиент извън ЕС']);
    expect(titles(treatmentsFor(TREATMENTS, 'person'))).toEqual(['20%', '9%']);
  });

  test('Before a counterparty is chosen the choice is the one of a company of Bulgaria', () => {
    expect(treatmentsFor(TREATMENTS, null)).toEqual(treatmentsFor(TREATMENTS, 'bg_company'));
    expect(lineTreatmentOf(TREATMENTS, null)?.title).toBe('20%');
  });

  test('A company outside the EU starts the lines with „Без ДДС: услуга за клиент извън ЕС“, one of the EU with „Без ДДС: услуга за фирма от ЕС“', () => {
    expect(lineTreatmentOf(TREATMENTS, 'non_eu_company')?.title).toBe('Без ДДС: услуга за клиент извън ЕС');
    expect(lineTreatmentOf(TREATMENTS, 'eu_company')?.title).toBe('Без ДДС: услуга за фирма от ЕС');
  });

  test('A Bulgarian company and a person start them with 20%', () => {
    expect(lineTreatmentOf(TREATMENTS, 'bg_company')?.title).toBe('20%');
    expect(lineTreatmentOf(TREATMENTS, 'person')?.title).toBe('20%');
  });

  test('Nordwind Logistik GmbH chosen: the untouched line takes the reverse charge, the line written at 20% stays', () => {
    const written = { ...emptyLine('sale_standard_20'), description: 'Обучение в София', unitPrice: '100' };
    const lines = linesForCounterparty([written, emptyLine('sale_standard_20')], TREATMENTS, 'eu_company', true);
    expect(lines.map((line) => line.vatTreatmentId)).toEqual(['sale_standard_20', 'sale_eu_services']);
  });

  test('Acme Corp. in place of Nordwind: the intra-community supply is not for it and becomes the service outside the EU', () => {
    const goods = { ...emptyLine('sale_icd_goods'), description: 'Стока', unitPrice: '50' };
    const lines = linesForCounterparty([goods], TREATMENTS, 'non_eu_company', true);
    expect(lines.map((line) => line.vatTreatmentId)).toEqual(['sale_non_eu_services']);
  });

  test('A draft as it opens keeps what its lines carry: only an untouched line follows the counterparty', () => {
    const goods = { ...emptyLine('sale_icd_goods'), description: 'Стока', unitPrice: '50' };
    const lines = linesForCounterparty([goods, emptyLine('sale_standard_20')], TREATMENTS, 'non_eu_company', false);
    expect(lines.map((line) => line.vatTreatmentId)).toEqual(['sale_icd_goods', 'sale_non_eu_services']);
  });
});

describe('the rows under the lines: the base of each treatment, the VAT of each rate, the whole VAT and the grounds', () => {
  // The titles and grounds are those of the reference table vat_treatments (packages/db/reference/vat_treatments.json).
  const row = (id: string, title: string, vatRateBp: number | null, legalBasis: string | null, netCents: number, vatCents: number) => ({
    vatTreatmentId: id,
    title,
    vatRateBp,
    legalBasis,
    netCents,
    vatCents,
  });
  const labels = (rows: readonly TotalsRow[]): [string, number][] => rows.map((r) => [r.label, r.cents]);

  test('Three lines of 3 × 0,33 € at 20%: „Основа 20%“ 2,97 €, „ДДС 20%“ 0,59 €, „Общо ДДС“ 0,59 €', () => {
    const sums = { vatCents: 59, vatBreakdown: [row('a', '20%', 2000, null, 297, 59)] };
    expect(labels(totalsRowsOf(sums))).toEqual([
      ['Основа 20%', 297],
      ['ДДС 20%', 59],
      ['Общо ДДС', 59],
    ]);
    expect(groundsOf(sums.vatBreakdown)).toEqual([]);
  });

  test('A document with two treatments shows the base of each; the one without VAT is named by its treatment and has no row of VAT', () => {
    const sums = {
      vatCents: 2000,
      vatBreakdown: [
        row('a', 'Без ДДС: услуга за фирма от ЕС', null, 'чл. 21, ал. 2 ЗДДС, обратно начисляване', 100_000, 0),
        row('b', '20%', 2000, null, 10_000, 2000),
      ],
    };
    expect(labels(totalsRowsOf(sums))).toEqual([
      ['Без ДДС: услуга за фирма от ЕС', 100_000],
      ['Основа 20%', 10_000],
      ['ДДС 20%', 2000],
      ['Общо ДДС', 2000],
    ]);
    expect(groundsOf(sums.vatBreakdown)).toEqual(['чл. 21, ал. 2 ЗДДС, обратно начисляване']);
  });

  test('A supply at 0% has its base under its title and no row of VAT; a ground two treatments share is said once', () => {
    const sums = {
      vatCents: 0,
      vatBreakdown: [
        row('a', '0%: износ на стоки извън ЕС', 0, 'чл. 28 ЗДДС', 5000, 0),
        row('b', 'Без ДДС: услуга за клиент извън ЕС', null, 'чл. 21, ал. 2 ЗДДС', 7000, 0),
        row('c', 'Друго без ДДС', null, 'чл. 21, ал. 2 ЗДДС', 100, 0),
      ],
    };
    expect(labels(totalsRowsOf(sums))).toEqual([
      ['0%: износ на стоки извън ЕС', 5000],
      ['Без ДДС: услуга за клиент извън ЕС', 7000],
      ['Друго без ДДС', 100],
      ['Общо ДДС', 0],
    ]);
    expect(groundsOf(sums.vatBreakdown)).toEqual(['чл. 28 ЗДДС', 'чл. 21, ал. 2 ЗДДС']);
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
