// The sheet of a sales document: everything that is printed on it, as the counterparty gets it. The documents are the
// ones of „Фючър Екс“ of the prototype's world; every text and every sum is written by hand.
import { describe, expect, test } from 'vitest';
import { type SheetDocument, documentSheet, protocolRefusal, voidedNumberSheet, voidingProtocol } from './index.ts';

const SUPPLIER = {
  name: 'Фючър Екс ЕООД',
  eik: '203456783',
  vatNumber: 'BG203456783',
  address: 'ул. Примерна 1, 1000 София',
  country: 'BG',
  iban: 'BG21STSA93000012345678',
  bankName: 'Банка ДСК',
};
const ALFA = { name: 'Алфа Софт ООД', eik: '999000113', vatNumber: 'BG999000113', address: 'ул. Тестова 5, 1000 София', country: 'BG' };
const ACME = { name: 'Acme Corp.', eik: null, vatNumber: null, address: '500 Market St, San Francisco', country: 'US' };
const TREATMENT = '019b5c11-0000-7000-8000-000000000101';
const OTHER_TREATMENT = '019b5c11-0000-7000-8000-000000000104';
const THIRD_TREATMENT = '019b5c11-0000-7000-8000-000000000106';

// Invoice 101 to Алфа Софт: 10 hours × 100,00 € and one laptop of 200,00 €, at 20 %: 1 200,00 € and 240,00 € of VAT.
const INVOICE: SheetDocument = {
  kind: 'invoice',
  voidReason: null,
  number: '0000000101',
  issueDate: '2026-11-05',
  taxEventDate: '2026-11-04',
  dueDate: '2026-11-19',
  paymentMethod: 'bank_transfer',
  orderReference: 'PO-4471',
  issuer: SUPPLIER,
  recipient: ALFA,
  lines: [
    { description: 'Консултантски услуги', unitCode: 'HUR', quantity: '10', unitPrice: '100', rateBp: 2000, netCents: 100000 },
    { description: 'Лаптоп', unitCode: 'H87', quantity: '1.5', unitPrice: '133.3333', rateBp: 2000, netCents: 20000 },
  ],
  vatBreakdown: [{ vatTreatmentId: TREATMENT, title: '20%', vatRateBp: 2000, legalBasis: null, netCents: 120000, vatCents: 24000 }],
  totals: { netCents: 120000, vatCents: 24000, grossCents: 144000 },
  currency: 'EUR',
  euro: null,
  reason: null,
  note: 'Благодарим ви.',
  issuedByName: 'Йоан Димитров',
  corrects: null,
  basedOn: null,
};

describe('the sheet of an invoice in euro', () => {
  const sheet = documentSheet(INVOICE);

  test('it is „ФАКТУРА“, an original, with its number, its dates, how and until when it is paid and the order', () => {
    expect(sheet.title).toBe('ФАКТУРА');
    expect(sheet.copy).toBe('ОРИГИНАЛ');
    expect(sheet.stamp).toBeNull();
    expect(sheet.voidReason).toBeNull();
    expect(sheet.link).toBeNull();
    expect(sheet.facts).toEqual([
      { label: 'Номер', value: '0000000101' },
      { label: 'Дата на издаване', value: '05.11.2026' },
      { label: 'Дата на данъчното събитие', value: '04.11.2026' },
      { label: 'Срок за плащане', value: '19.11.2026' },
      { label: 'Начин на плащане', value: 'По банка' },
      { label: 'Поръчка №', value: 'PO-4471' },
    ]);
  });

  test('the two sides carry the name, the ЕИК, the VAT number and the address', () => {
    expect(sheet.supplier).toEqual({ label: 'Доставчик', name: 'Фючър Екс ЕООД', details: ['ЕИК: 203456783', 'ДДС №: BG203456783', 'Адрес: ул. Примерна 1, 1000 София'] });
    expect(sheet.recipient).toEqual({ label: 'Получател', name: 'Алфа Софт ООД', details: ['ЕИК: 999000113', 'ДДС №: BG999000113', 'Адрес: ул. Тестова 5, 1000 София'] });
  });

  test('a line is its place, description, unit, quantity, price, rate and value, with a decimal comma', () => {
    expect(sheet.columns.map((column) => column.title)).toEqual(['№', 'Описание', 'Мярка', 'Количество', 'Ед. цена', 'ДДС', 'Стойност']);
    expect(sheet.columns.map((column) => column.align)).toEqual(['left', 'left', 'right', 'right', 'right', 'right', 'right']);
    expect(sheet.rows).toEqual([
      ['1', 'Консултантски услуги', 'час', '10', '100,00', '20%', '1 000,00'],
      ['2', 'Лаптоп', 'бр.', '1,5', '133,3333', '20%', '200,00'],
    ]);
  });

  test('the sums are the base and the VAT of the rate, the whole VAT and, strong, what is paid in the currency', () => {
    expect(sheet.sums).toEqual([
      { label: 'Данъчна основа 20%', value: '1 200,00', strong: false },
      { label: 'ДДС 20%', value: '240,00', strong: false },
      { label: 'Общо ДДС', value: '240,00', strong: false },
      { label: 'Сума за плащане', value: '1 440,00 EUR', strong: true },
    ]);
    expect(sheet.grounds).toEqual([]);
  });

  test('under the sums: the currency, the bank account, the note and who made it', () => {
    expect(sheet.remarks).toEqual(['Всички суми са в евро (EUR).', 'Банкова сметка (IBAN): BG21STSA93000012345678', 'Банка: Банка ДСК']);
    expect(sheet.reason).toBeNull();
    expect(sheet.note).toBe('Благодарим ви.');
    expect(sheet.issuedBy).toBe('Съставил: Йоан Димитров');
  });
});


describe('a supply without VAT, a payment in cash and a document in another currency', () => {
  test('a supply without VAT prints the title of its treatment as the base, no VAT of a rate, and its ground once', () => {
    // 1 000,00 € of a service to a company of the EU without VAT and 100,00 € at 20 % with 20,00 € of VAT.
    const sheet = documentSheet({
      ...INVOICE,
      lines: [
        { description: 'Разработка', unitCode: 'HUR', quantity: '10', unitPrice: '100', rateBp: null, netCents: 100000 },
        { description: 'Поддръжка', unitCode: 'MON', quantity: '1', unitPrice: '0', rateBp: null, netCents: 0 },
        { description: 'Обучение в София', unitCode: 'H87', quantity: '1', unitPrice: '100', rateBp: 2000, netCents: 10000 },
      ],
      vatBreakdown: [
        { vatTreatmentId: OTHER_TREATMENT, title: 'Без ДДС: услуга за фирма от ЕС', vatRateBp: null, legalBasis: 'чл. 21, ал. 2 ЗДДС', netCents: 100000, vatCents: 0 },
        { vatTreatmentId: THIRD_TREATMENT, title: 'Без ДДС: услуга извън ЕС', vatRateBp: null, legalBasis: 'чл. 21, ал. 2 ЗДДС', netCents: 0, vatCents: 0 },
        { vatTreatmentId: TREATMENT, title: '20%', vatRateBp: 2000, legalBasis: null, netCents: 10000, vatCents: 2000 },
      ],
      totals: { netCents: 110000, vatCents: 2000, grossCents: 112000 },
    });
    expect(sheet.rows[0]).toEqual(['1', 'Разработка', 'час', '10', '100,00', '', '1 000,00']);
    expect(sheet.sums).toEqual([
      { label: 'Без ДДС: услуга за фирма от ЕС', value: '1 000,00', strong: false },
      { label: 'Без ДДС: услуга извън ЕС', value: '0,00', strong: false },
      { label: 'Данъчна основа 20%', value: '100,00', strong: false },
      { label: 'ДДС 20%', value: '20,00', strong: false },
      { label: 'Общо ДДС', value: '20,00', strong: false },
      { label: 'Сума за плащане', value: '1 120,00 EUR', strong: true },
    ]);
    expect(sheet.grounds).toEqual(['Основание за неначисляване на ДДС: чл. 21, ал. 2 ЗДДС']);
  });

  test('a document paid in cash, with no term, no order, no note and nobody named prints none of them and no bank account, and says it has no term', () => {
    const sheet = documentSheet({ ...INVOICE, paymentMethod: 'cash', dueDate: null, orderReference: null, note: '  ', issuedByName: null });
    expect(sheet.facts.map((fact) => fact.label)).toEqual(['Номер', 'Дата на издаване', 'Дата на данъчното събитие', 'Срок за плащане', 'Начин на плащане']);
    // ЗДДС чл. 114 asks for no term; its UBL file says the same in the terms of payment (BT-20, BR-CO-25).
    expect(sheet.facts).toContainEqual({ label: 'Срок за плащане', value: 'без срок' });
    expect(sheet.facts.at(-1)).toEqual({ label: 'Начин на плащане', value: 'В брой' });
    expect(sheet.remarks).toEqual(['Всички суми са в евро (EUR).']);
    expect(sheet.note).toBeNull();
    expect(sheet.issuedBy).toBeNull();
  });

  test('a company without a bank account prints none, and a side without ЕИК and VAT number only its address', () => {
    const sheet = documentSheet({ ...INVOICE, issuer: { ...SUPPLIER, iban: null, bankName: null }, recipient: ACME });
    expect(sheet.remarks).toEqual(['Всички суми са в евро (EUR).']);
    expect(sheet.recipient).toEqual({ label: 'Получател', name: 'Acme Corp.', details: ['Адрес: 500 Market St, San Francisco'] });
  });

  test('an invoice in dollars prints its sums in dollars, and the base and the VAT in euro with the rate of the ECB and its day', () => {
    // „Integration work“ for Acme Corp.: 40 hours × 70 USD; at 1.0968 USD for a euro on 18.11.2026 that is 2 552,88 €.
    const sheet = documentSheet({
      ...INVOICE,
      recipient: ACME,
      lines: [{ description: 'Integration work', unitCode: 'HUR', quantity: '40', unitPrice: '70', rateBp: null, netCents: 280000 }],
      vatBreakdown: [{ vatTreatmentId: THIRD_TREATMENT, title: 'Без ДДС: услуга извън ЕС', vatRateBp: null, legalBasis: 'чл. 21, ал. 2 ЗДДС', netCents: 280000, vatCents: 0 }],
      totals: { netCents: 280000, vatCents: 0, grossCents: 280000 },
      currency: 'USD',
      euro: { rate: '1.096800', rateDate: '2026-11-18', netCents: 255288, vatCents: 0, grossCents: 255288 },
    });
    expect(sheet.sums.at(-1)).toEqual({ label: 'Сума за плащане', value: '2 800,00 USD', strong: true });
    expect(sheet.remarks).toEqual([
      'Сумите са в USD.',
      'Данъчна основа в евро: 2 552,88 EUR',
      'ДДС в евро: 0,00 EUR',
      'Курс на ЕЦБ за 18.11.2026: 1 EUR = 1,0968 USD',
      'Банкова сметка (IBAN): BG21STSA93000012345678',
      'Банка: Банка ДСК',
    ]);
  });
});


describe('the four kinds', () => {
  // Credit note 111 to invoice 101: one hour less, 100,00 € and 20,00 € of VAT. Its own sums are positive.
  const CREDIT_NOTE: SheetDocument = {
    ...INVOICE,
    kind: 'credit_note',
    number: '0000000111',
    issueDate: '2026-12-10',
    taxEventDate: '2026-12-10',
    orderReference: null,
    lines: [{ description: 'Консултантски услуги', unitCode: 'HUR', quantity: '1', unitPrice: '100', rateBp: 2000, netCents: 10000 }],
    vatBreakdown: [{ vatTreatmentId: TREATMENT, title: '20%', vatRateBp: 2000, legalBasis: null, netCents: 10000, vatCents: 2000 }],
    totals: { netCents: 10000, vatCents: 2000, grossCents: 12000 },
    reason: 'Отчетен един час повече',
    corrects: { number: '0000000101', issueDate: '2026-11-05' },
  };

  // The term of payment is on a credit note too: its UBL file carries it (BT-9; rule BR-CO-25 of EN 16931 asks for it
  // while the sum to pay is above zero), and the sheet and the file say the same.
  test('a credit note is „КРЕДИТНО ИЗВЕСТИЕ“ to its invoice, with why it is issued, its sums without a minus and its term of payment', () => {
    const sheet = documentSheet(CREDIT_NOTE);
    expect(sheet.title).toBe('КРЕДИТНО ИЗВЕСТИЕ');
    expect(sheet.copy).toBe('ОРИГИНАЛ');
    expect(sheet.link).toBe('Към фактура № 0000000101 от 05.11.2026');
    expect(sheet.reason).toBe('Основание: Отчетен един час повече');
    expect(sheet.facts.map((fact) => fact.label)).toEqual(['Номер', 'Дата на издаване', 'Дата на данъчното събитие', 'Срок за плащане', 'Начин на плащане']);
    expect(sheet.facts).toContainEqual({ label: 'Срок за плащане', value: '19.11.2026' });
    expect(sheet.sums.at(-1)).toEqual({ label: 'Сума за плащане', value: '120,00 EUR', strong: true });
  });

  test('a debit note is „ДЕБИТНО ИЗВЕСТИЕ“ to its invoice, with why it is issued and its term of payment', () => {
    const sheet = documentSheet({ ...CREDIT_NOTE, kind: 'debit_note', reason: 'Допълнителен час', dueDate: '2026-12-24' });
    expect(sheet.title).toBe('ДЕБИТНО ИЗВЕСТИЕ');
    expect(sheet.link).toBe('Към фактура № 0000000101 от 05.11.2026');
    expect(sheet.reason).toBe('Основание: Допълнителен час');
    expect(sheet.facts).toContainEqual({ label: 'Срок за плащане', value: '24.12.2026' });
  });

  test('a proforma is „ПРОФОРМА ФАКТУРА“: not an original, and with no tax event', () => {
    const sheet = documentSheet({ ...INVOICE, kind: 'proforma', number: '0000000020' });
    expect(sheet.title).toBe('ПРОФОРМА ФАКТУРА');
    expect(sheet.copy).toBeNull();
    expect(sheet.facts.map((fact) => fact.label)).toEqual(['Номер', 'Дата на издаване', 'Срок за плащане', 'Начин на плащане', 'Поръчка №']);
    expect(sheet.sums.at(-1)).toEqual({ label: 'Сума за плащане', value: '1 440,00 EUR', strong: true });
  });

  test('an invoice made by a proforma says by which one', () => {
    expect(documentSheet({ ...INVOICE, basedOn: { number: '0000000020', issueDate: '2026-11-02' } }).link).toBe('По проформа № 0000000020 от 02.11.2026');
  });
});

describe('a void document', () => {
  test('a void invoice carries „АНУЛИРАНА“ and the reason, and everything it carried before', () => {
    const sheet = documentSheet({ ...INVOICE, voidReason: 'Сгрешен получател' });
    expect(sheet.stamp).toBe('АНУЛИРАНА');
    expect(sheet.voidReason).toBe('Причина за анулиране: Сгрешен получател');
    expect({ ...sheet, stamp: null, voidReason: null }).toEqual(documentSheet(INVOICE));
  });

  test('a void proforma is „АНУЛИРАНА“, a void note „АНУЛИРАНО“', () => {
    expect(documentSheet({ ...INVOICE, kind: 'proforma', voidReason: 'Отказана' }).stamp).toBe('АНУЛИРАНА');
    expect(documentSheet({ ...INVOICE, kind: 'credit_note', voidReason: 'Сгрешена сума' }).stamp).toBe('АНУЛИРАНО');
    expect(documentSheet({ ...INVOICE, kind: 'debit_note', voidReason: 'Сгрешена сума' }).stamp).toBe('АНУЛИРАНО');
  });
});

describe('the protocol of the voiding (ЗДДС чл. 116, ал. 4)', () => {
  // Invoice 106 to Алфа Софт of 12.11.2026, made void on 14.11.2026.
  const VOIDED = { kind: 'invoice', number: '0000000106', issueDate: '2026-11-12', voidReason: 'Сгрешен получател', voidedOn: '2026-11-14', issuer: SUPPLIER, recipient: ALFA } as const;

  test('it carries the ground, the number and the date of the void document, the two sides and a place for the signature of each', () => {
    const protocol = voidingProtocol({ ...VOIDED, replacements: [] });
    expect(protocol.title).toBe('ПРОТОКОЛ ЗА АНУЛИРАНЕ');
    expect(protocol.subtitle).toBe('по чл. 116, ал. 4 от ЗДДС');
    expect(protocol.facts).toEqual([
      { label: 'Дата на протокола', value: '14.11.2026' },
      { label: 'Анулиран документ', value: 'Фактура № 0000000106 от 12.11.2026' },
      { label: 'Основание за анулирането', value: 'Сгрешен получател' },
      { label: 'Нов документ', value: 'не е издаден' },
    ]);
    expect(protocol.supplier.name).toBe('Фючър Екс ЕООД');
    expect(protocol.supplier.details).toContain('ЕИК: 203456783');
    expect(protocol.recipient).toEqual({ label: 'Получател', name: 'Алфа Софт ООД', details: ['ЕИК: 999000113', 'ДДС №: BG999000113', 'Адрес: ул. Тестова 5, 1000 София'] });
    expect(protocol.signatures).toEqual([
      { label: 'За доставчика', hint: 'име, длъжност, подпис' },
      { label: 'За получателя', hint: 'име, длъжност, подпис' },
    ]);
  });

  test('it carries the number and the date of the new document issued in its place', () => {
    const protocol = voidingProtocol({ ...VOIDED, replacements: [{ kind: 'invoice', number: '0000000112', issueDate: '2026-11-14' }] });
    expect(protocol.facts.at(-1)).toEqual({ label: 'Нов документ', value: 'Фактура № 0000000112 от 14.11.2026' });
  });

  test('a void credit note is named as one', () => {
    const protocol = voidingProtocol({ ...VOIDED, kind: 'credit_note', replacements: [{ kind: 'credit_note', number: '0000000113', issueDate: '2026-11-15' }] });
    expect(protocol.facts[1]).toEqual({ label: 'Анулиран документ', value: 'Кредитно известие № 0000000106 от 12.11.2026' });
    expect(protocol.facts.at(-1)).toEqual({ label: 'Нов документ', value: 'Кредитно известие № 0000000113 от 15.11.2026' });
  });

  test('only a void document has one, and never a void number that fills a gap: nothing was issued with it', () => {
    expect(protocolRefusal({ status: 'void', fillsGap: false })).toBeNull();
    expect(protocolRefusal({ status: 'issued', fillsGap: false })).toEqual({ code: 'NOT_VOID', message: 'Протокол за анулиране има само анулиран документ' });
    expect(protocolRefusal({ status: 'draft', fillsGap: false })?.code).toBe('NOT_VOID');
    expect(protocolRefusal({ status: 'void', fillsGap: true })).toEqual({
      code: 'FILLS_GAP',
      message: 'Този документ запълва пропуск в номерацията: с номера му нищо не е издавано и протокол няма',
    });
  });
});

describe('the sheet of a void number that fills a gap', () => {
  const sheet = voidedNumberSheet({ kind: 'invoice', number: '0000000108', voidedOn: '2026-12-17', voidReason: 'Анулиран номер, запълва пропуск', issuer: SUPPLIER });

  test('it is a void invoice of the company: its number, the day it was made void, the stamp and the reason', () => {
    expect(sheet.title).toBe('ФАКТУРА');
    expect(sheet.stamp).toBe('АНУЛИРАНА');
    expect(sheet.voidReason).toBe('Причина за анулиране: Анулиран номер, запълва пропуск');
    expect(sheet.facts).toEqual([
      { label: 'Номер', value: '0000000108' },
      { label: 'Дата на анулиране', value: '17.12.2026' },
    ]);
    expect(sheet.supplier).toEqual({ label: 'Издател', name: 'Фючър Екс ЕООД', details: ['ЕИК: 203456783', 'ДДС №: BG203456783', 'Адрес: ул. Примерна 1, 1000 София'] });
  });

  test('nothing was issued with the number: no original, no recipient, no lines, no sums and nothing to pay', () => {
    expect(sheet.copy).toBeNull();
    expect(sheet.recipient).toBeNull();
    expect(sheet.columns).toEqual([]);
    expect(sheet.rows).toEqual([]);
    expect(sheet.sums).toEqual([]);
    expect(sheet.grounds).toEqual([]);
    expect(sheet.remarks).toEqual([]);
    expect([sheet.link, sheet.reason, sheet.note, sheet.issuedBy]).toEqual([null, null, null, null]);
  });
});

describe('the price of a unit on the sheet', () => {
  const priced = (unitPrice: string): string | undefined => documentSheet({ ...INVOICE, lines: [{ description: 'Сървър', unitCode: 'H87', quantity: '2', unitPrice, rateBp: 2000, netCents: 0 }] }).rows[0]?.[4];

  test('its thousands are set apart by a space, as in every other amount, and it keeps its own decimals', () => {
    expect(priced('1250.5')).toBe('1 250,50');
    expect(priced('1234567.8912')).toBe('1 234 567,8912');
    expect(priced('999.99')).toBe('999,99');
    expect(priced('1000')).toBe('1 000,00');
    expect(priced('0.0005')).toBe('0,0005');
  });
});
