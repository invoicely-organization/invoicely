// The PDF of a sales document carries what its sheet carries, and the protocol of a voiding what the law asks of it.
// Each file is drawn from fixed data through the sheet of packages/domain and read back with pdf-parse, as the samples
// are (apps/api/scripts/samples/samples.test.ts).
import { PDFParse } from 'pdf-parse';
import { invoiceTotals } from '@invoicely/domain/vat';
import { type SheetDocument, documentSheet, voidingProtocol } from '@invoicely/domain/sheet';
import type { DocumentSheet } from '@invoicely/shared';
import { describe, expect, test } from 'vitest';
import { renderDocumentPdf, renderVoidingProtocolPdf } from './document-pdf.ts';
import { type IssuedDocumentRecord, sheetDocumentOf } from './invoice-snapshots.ts';

const TREATMENT = '0193a000-0000-7000-8000-000000000001';
const OTHER_TREATMENT = '0193a000-0000-7000-8000-000000000002';
const INFO = { title: 'ФАКТУРА 0000000150', author: 'Фирма А ЕООД', createdAt: new Date('2026-11-30T08:00:00Z') };

const SUPPLIER = {
  name: 'Фирма А ЕООД',
  eik: '203456783',
  vatNumber: 'BG203456783',
  address: 'ул. Примерна 1, 1000 София',
  country: 'BG',
  iban: 'BG21STSA93000012345678',
  bankName: 'Банка ДСК',
};
const CLIENT = { name: 'Клиент Едно ООД', eik: '999000113', vatNumber: 'BG999000113', address: 'ул. Тестова 5, 1000 София', country: 'BG' };

// 10 hours × 100,00 € and a laptop of 200,00 €, at 20 %: 1 200,00 € and 240,00 € of VAT.
const INVOICE: SheetDocument = {
  kind: 'invoice',
  voidReason: null,
  number: '0000000150',
  issueDate: '2026-11-30',
  taxEventDate: '2026-11-30',
  dueDate: '2026-12-14',
  paymentMethod: 'bank_transfer',
  orderReference: 'PO-4471',
  issuer: SUPPLIER,
  recipient: CLIENT,
  lines: [
    { description: 'Консултантски услуги', unitCode: 'HUR', quantity: '10', unitPrice: '100', rateBp: 2000, netCents: 100000 },
    { description: 'Лаптоп', unitCode: 'H87', quantity: '1', unitPrice: '200', rateBp: 2000, netCents: 20000 },
  ],
  vatBreakdown: [{ vatTreatmentId: TREATMENT, title: '20%', vatRateBp: 2000, legalBasis: null, netCents: 120000, vatCents: 24000 }],
  totals: { netCents: 120000, vatCents: 24000, grossCents: 144000 },
  currency: 'EUR',
  euro: null,
  reason: null,
  note: 'Благодарим ви.',
  issuedByName: 'Мария Тестова',
  corrects: null,
  basedOn: null,
};

// „Integration work“ for Acme Corp.: 40 hours × 70 USD; at 1.0968 USD for a euro on 18.11.2026 that is 2 552,88 €.
const IN_DOLLARS: SheetDocument = {
  ...INVOICE,
  lines: [{ description: 'Integration work', unitCode: 'HUR', quantity: '40', unitPrice: '70', rateBp: null, netCents: 280000 }],
  vatBreakdown: [{ vatTreatmentId: OTHER_TREATMENT, title: 'Услуга извън ЕС', vatRateBp: null, legalBasis: 'чл. 21, ал. 2 ЗДДС', netCents: 280000, vatCents: 0 }],
  totals: { netCents: 280000, vatCents: 0, grossCents: 280000 },
  currency: 'USD',
  euro: { rate: '1.096800', rateDate: '2026-11-18', netCents: 255288, vatCents: 0, grossCents: 255288 },
};

// One hour less of invoice 150: 100,00 € and 20,00 € of VAT.
const CREDIT_NOTE: SheetDocument = {
  ...INVOICE,
  kind: 'credit_note',
  number: '0000000151',
  issueDate: '2026-12-02',
  taxEventDate: '2026-12-02',
  orderReference: null,
  lines: [{ description: 'Консултантски услуги', unitCode: 'HUR', quantity: '1', unitPrice: '100', rateBp: 2000, netCents: 10000 }],
  vatBreakdown: [{ vatTreatmentId: TREATMENT, title: '20%', vatRateBp: 2000, legalBasis: null, netCents: 10000, vatCents: 2000 }],
  totals: { netCents: 10000, vatCents: 2000, grossCents: 12000 },
  reason: 'Отчетен един час повече',
  corrects: { number: '0000000150', issueDate: '2026-11-30' },
};

async function read(bytes: Uint8Array): Promise<{ text: string; pages: number; created: string }> {
  const parser = new PDFParse({ data: new Uint8Array(bytes) });
  try {
    const result = await parser.getText();
    const info = (await parser.getInfo()).info as { CreationDate?: unknown } | undefined;
    return {
      text: result.text.replace(/\s+/g, ' '),
      pages: result.total,
      created: typeof info?.CreationDate === 'string' ? info.CreationDate : '',
    };
  } finally {
    await parser.destroy();
  }
}


// Every text of the sheet, as the PDF must carry it: a fact and a sum as „name: value“, a row of the table cell by cell.
function textsOf(sheet: DocumentSheet): string[] {
  return [
    sheet.title,
    sheet.copy,
    sheet.stamp,
    sheet.voidReason,
    sheet.link,
    ...sheet.facts.map((fact) => `${fact.label}: ${fact.value}`),
    ...[sheet.supplier, sheet.recipient].flatMap((side) => [side.label, side.name, ...side.details]),
    ...sheet.columns.map((column) => column.title),
    ...sheet.rows.flat(),
    ...sheet.sums.map((sum) => `${sum.label}: ${sum.value}`),
    ...sheet.grounds,
    ...sheet.remarks,
    sheet.reason,
    sheet.note,
    sheet.issuedBy,
  ].filter((text): text is string => text !== null && text !== '');
}

async function pdfOf(document: SheetDocument): Promise<{ text: string; pages: number; sheet: DocumentSheet }> {
  const sheet = documentSheet(document);
  return { ...(await read(await renderDocumentPdf(sheet, INFO))), sheet };
}

describe('the PDF carries everything its sheet carries', () => {
  test.each([
    ['an invoice', INVOICE],
    ['an invoice in dollars', IN_DOLLARS],
    ['a credit note', CREDIT_NOTE],
    ['a debit note', { ...CREDIT_NOTE, kind: 'debit_note', reason: 'Допълнителен час' }],
    ['a proforma', { ...INVOICE, kind: 'proforma', number: '0000000020' }],
    ['an invoice by a proforma', { ...INVOICE, basedOn: { number: '0000000020', issueDate: '2026-11-02' } }],
    ['a void invoice', { ...INVOICE, voidReason: 'Сгрешен получател' }],
  ] as const)('%s', async (_name, document) => {
    const { text, sheet } = await pdfOf(document);
    for (const part of textsOf(sheet)) expect(text, `the PDF has no „${part}“`).toContain(part);
  });
});

describe('the PDF of each kind', () => {
  test('a credit note has its title, the invoice it is to, why it is issued and its sums', async () => {
    const { text } = await pdfOf(CREDIT_NOTE);
    for (const part of ['КРЕДИТНО ИЗВЕСТИЕ', 'ОРИГИНАЛ', 'Номер: 0000000151', 'Към фактура № 0000000150 от 30.11.2026', 'Основание: Отчетен един час повече', 'Данъчна основа 20%: 100,00', 'ДДС 20%: 20,00', 'Сума за плащане: 120,00 EUR', 'Начин на плащане: По банка', 'BG21STSA93000012345678']) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
    expect(text).not.toContain('ФАКТУРА');
  });

  test('a debit note has its title, the invoice it is to and why it is issued', async () => {
    const { text } = await pdfOf({ ...CREDIT_NOTE, kind: 'debit_note', reason: 'Допълнителен час' });
    for (const part of ['ДЕБИТНО ИЗВЕСТИЕ', 'Към фактура № 0000000150 от 30.11.2026', 'Основание: Допълнителен час', 'Сума за плащане: 120,00 EUR']) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
  });

  test('a proforma has its title, no „ОРИГИНАЛ“ and no tax event', async () => {
    const { text } = await pdfOf({ ...INVOICE, kind: 'proforma', number: '0000000020' });
    for (const part of ['ПРОФОРМА ФАКТУРА', 'Номер: 0000000020', 'Дата на издаване: 30.11.2026', 'Срок за плащане: 14.12.2026', 'Сума за плащане: 1 440,00 EUR']) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
    expect(text).not.toContain('ОРИГИНАЛ');
    expect(text).not.toContain('данъчното събитие');
  });

  test('an invoice made by a proforma names it', async () => {
    expect((await pdfOf({ ...INVOICE, basedOn: { number: '0000000020', issueDate: '2026-11-02' } })).text).toContain('По проформа № 0000000020 от 02.11.2026');
  });

  test('a note in dollars prints its sums in dollars and the base and the VAT in euro with the rate and its day', async () => {
    // A credit note of 10 hours of „Integration work“: 700,00 USD; at 1.1012 USD for a euro on 02.12.2026 that is 635,67 €.
    const { text } = await pdfOf({
      ...CREDIT_NOTE,
      lines: [{ description: 'Integration work', unitCode: 'HUR', quantity: '10', unitPrice: '70', rateBp: null, netCents: 70000 }],
      vatBreakdown: [{ vatTreatmentId: OTHER_TREATMENT, title: 'Услуга извън ЕС', vatRateBp: null, legalBasis: 'чл. 21, ал. 2 ЗДДС', netCents: 70000, vatCents: 0 }],
      totals: { netCents: 70000, vatCents: 0, grossCents: 70000 },
      currency: 'USD',
      euro: { rate: '1.101200', rateDate: '2026-12-02', netCents: 63567, vatCents: 0, grossCents: 63567 },
    });
    for (const part of ['КРЕДИТНО ИЗВЕСТИЕ', 'Сума за плащане: 700,00 USD', 'Сумите са в USD.', 'Данъчна основа в евро: 635,67 EUR', 'ДДС в евро: 0,00 EUR', 'Курс на ЕЦБ за 02.12.2026: 1 EUR = 1,1012 USD']) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
  });
});

describe('the PDF of a void document', () => {
  test('it carries „АНУЛИРАНА“ and the reason, and still everything of the invoice', async () => {
    const { text, pages } = await pdfOf({ ...INVOICE, voidReason: 'Сгрешен получател' });
    for (const part of ['АНУЛИРАНА', 'Причина за анулиране: Сгрешен получател', 'ФАКТУРА', 'Номер: 0000000150', 'Сума за плащане: 1 440,00 EUR']) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
    expect(pages).toBe(1);
  });

  test('a document that is not void carries no „АНУЛИРАН“', async () => {
    expect((await pdfOf(INVOICE)).text).not.toContain('АНУЛИРАН');
  });
});

describe('the PDF of the protocol of a voiding', () => {
  const VOIDED = { kind: 'invoice', number: '0000000150', issueDate: '2026-11-30', voidReason: 'Сгрешен получател', voidedOn: '2026-12-01', issuer: SUPPLIER, recipient: CLIENT } as const;
  const info = { title: 'ПРОТОКОЛ ЗА АНУЛИРАНЕ 0000000150', author: 'Фирма А ЕООД', createdAt: new Date('2026-12-01T10:00:00Z') };

  test('it carries the ground, the number and the date of the void document, the two sides and a place for two signatures', async () => {
    const bytes = await renderVoidingProtocolPdf(voidingProtocol({ ...VOIDED, replacements: [] }), info);
    const { text, pages } = await read(bytes);
    for (const part of [
      'ПРОТОКОЛ ЗА АНУЛИРАНЕ',
      'по чл. 116, ал. 4 от ЗДДС',
      'Дата на протокола: 01.12.2026',
      'Анулиран документ: Фактура № 0000000150 от 30.11.2026',
      'Основание за анулирането: Сгрешен получател',
      'Нов документ: не е издаден',
      'Доставчик',
      'Фирма А ЕООД',
      'ЕИК: 203456783',
      'Получател',
      'Клиент Едно ООД',
      'ДДС №: BG999000113',
      'За доставчика',
      'За получателя',
      'име, длъжност, подпис',
    ]) {
      expect(text, `the protocol has no „${part}“`).toContain(part);
    }
    expect(pages).toBe(1);
    expect(Buffer.from(await renderVoidingProtocolPdf(voidingProtocol({ ...VOIDED, replacements: [] }), info)).equals(Buffer.from(bytes))).toBe(true);
  });

  test('it carries the number and the date of the new document issued in its place', async () => {
    const protocol = voidingProtocol({ ...VOIDED, replacements: [{ kind: 'invoice', number: '0000000152', issueDate: '2026-12-01' }] });
    const { text } = await read(await renderVoidingProtocolPdf(protocol, info));
    expect(text).toContain('Нов документ: Фактура № 0000000152 от 01.12.2026');
    expect(text).not.toContain('не е издаден');
  });
});

describe('the PDF of an issued invoice', () => {
  test('it has „ФАКТУРА“, the number, the two sides, the VAT number of the recipient, the sum and the IBAN', async () => {
    const { text, pages } = await read(await renderDocumentPdf(documentSheet(INVOICE), INFO));
    for (const part of ['ФАКТУРА', '0000000150', 'Фирма А ЕООД', 'Клиент Едно ООД', 'BG999000113', '1 440,00', 'BG21STSA93000012345678']) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
    expect(pages).toBe(1);
  });

  test('it has what an invoice carries by ЗДДС чл. 114: the dates, the lines with quantity, price and rate, the base and the tax', async () => {
    const { text } = await read(await renderDocumentPdf(documentSheet(INVOICE), INFO));
    for (const part of [
      'ОРИГИНАЛ',
      'Дата на издаване: 30.11.2026',
      'Дата на данъчното събитие: 30.11.2026',
      'Срок за плащане: 14.12.2026',
      'Начин на плащане: По банка',
      'Поръчка №: PO-4471',
      'ЕИК: 203456783',
      'ДДС №: BG203456783',
      'Адрес: ул. Тестова 5, 1000 София',
      'Консултантски услуги',
      '100,00',
      '20%',
      '1 000,00',
      'Данъчна основа 20%: 1 200,00',
      'ДДС 20%: 240,00',
      'Общо ДДС: 240,00',
      'Сума за плащане: 1 440,00 EUR',
      'Банка: Банка ДСК',
      'Благодарим ви.',
      'Съставил: Мария Тестова',
    ]) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
  });

  test('a supply without VAT prints its ground, and an invoice without a bank account prints no IBAN', async () => {
    const { text } = await read(
      await renderDocumentPdf(
        documentSheet({
        ...INVOICE,
        issuer: { ...INVOICE.issuer, iban: null, bankName: null },
        lines: [{ description: 'Услуга', unitCode: 'H87', quantity: '1', unitPrice: '100', rateBp: null, netCents: 10000 }],
        vatBreakdown: [
          { vatTreatmentId: TREATMENT, title: 'Обратно начисляване', vatRateBp: null, legalBasis: 'чл. 21, ал. 2 ЗДДС', netCents: 10000, vatCents: 0 },
        ],
        totals: { netCents: 10000, vatCents: 0, grossCents: 10000 },
        }),
        INFO,
      ),
    );
    expect(text).toContain('Обратно начисляване: 100,00');
    expect(text).toContain('Общо ДДС: 0,00');
    expect(text).toContain('Основание за неначисляване на ДДС: чл. 21, ал. 2 ЗДДС');
    expect(text).not.toContain('IBAN');
  });

  test('three lines of 3 × 0,33 € at 20% print a base of 2,97 € and 0,59 € of VAT, not 0,60 €', async () => {
    const line = { description: 'Химикалка', unitCode: 'H87', quantity: '3', unitPrice: '0.33', rateBp: 2000 } as const;
    const totals = invoiceTotals([line, line, line].map((l) => ({ ...l, vatTreatmentId: TREATMENT })));
    const { text } = await read(
      await renderDocumentPdf(
        documentSheet({
        ...INVOICE,
        lines: totals.lines.map((sums) => ({ ...line, netCents: sums.netCents })),
        vatBreakdown: totals.byTreatment.map((row) => ({ ...row, title: '20%', vatRateBp: row.rateBp, legalBasis: null })),
        totals: { netCents: totals.netCents, vatCents: totals.vatCents, grossCents: totals.grossCents },
        }),
        INFO,
      ),
    );
    for (const part of ['Данъчна основа 20%: 2,97', 'ДДС 20%: 0,59', 'Общо ДДС: 0,59', 'Сума за плащане: 3,56 EUR']) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
    expect(text).not.toContain('0,60');
  });

  test('a document with two treatments prints the base of each, the VAT of the rate, the whole VAT and the ground', async () => {
    // By hand: 1 000,00 € of a service to a company of the EU without VAT and 100,00 € at 20% with 20,00 € of VAT.
    const { text } = await read(
      await renderDocumentPdf(
        documentSheet({
        ...INVOICE,
        lines: [
          { description: 'Разработка', unitCode: 'HUR', quantity: '10', unitPrice: '100', rateBp: null, netCents: 100000 },
          { description: 'Обучение в София', unitCode: 'H87', quantity: '1', unitPrice: '100', rateBp: 2000, netCents: 10000 },
        ],
        vatBreakdown: [
          { vatTreatmentId: OTHER_TREATMENT, title: 'Без ДДС: услуга за фирма от ЕС', vatRateBp: null, legalBasis: 'чл. 21, ал. 2 ЗДДС, обратно начисляване', netCents: 100000, vatCents: 0 },
          { vatTreatmentId: TREATMENT, title: '20%', vatRateBp: 2000, legalBasis: null, netCents: 10000, vatCents: 2000 },
        ],
        totals: { netCents: 110000, vatCents: 2000, grossCents: 112000 },
        }),
        INFO,
      ),
    );
    for (const part of [
      'Без ДДС: услуга за фирма от ЕС: 1 000,00',
      'Данъчна основа 20%: 100,00',
      'ДДС 20%: 20,00',
      'Общо ДДС: 20,00',
      'Сума за плащане: 1 120,00 EUR',
      'Основание за неначисляване на ДДС: чл. 21, ал. 2 ЗДДС, обратно начисляване',
    ]) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
  });

  test('an invoice in dollars prints its sums in dollars, and the base and the VAT in euro with the rate of the ECB and its day', async () => {
    const { text } = await pdfOf(IN_DOLLARS);
    for (const part of [
      'Сума за плащане: 2 800,00 USD',
      'Сумите са в USD.',
      'Данъчна основа в евро: 2 552,88 EUR',
      'ДДС в евро: 0,00 EUR',
      'Курс на ЕЦБ за 18.11.2026: 1 EUR = 1,0968 USD',
    ]) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
    expect(text).not.toContain('Всички суми са в евро');
  });

  test('an invoice in euro prints no rate and no second sums', async () => {
    const { text } = await read(await renderDocumentPdf(documentSheet(INVOICE), INFO));
    expect(text).toContain('Всички суми са в евро (EUR).');
    expect(text).not.toContain('Курс на ЕЦБ');
    expect(text).not.toContain('в евро:');
  });

  test('the same invoice gives the same file, dated at the moment of „Издай“, and 200 lines go on to more pages', async () => {
    const first = await renderDocumentPdf(documentSheet(INVOICE), INFO);
    expect(Buffer.from(await renderDocumentPdf(documentSheet(INVOICE), INFO)).equals(Buffer.from(first))).toBe(true);
    expect((await read(first)).created.slice(0, 10)).toBe('D:20261130');

    const line = INVOICE.lines[0];
    if (line === undefined) throw new Error('the invoice of the test has no line');
    const long = await read(await renderDocumentPdf(documentSheet({ ...INVOICE, lines: Array.from({ length: 200 }, () => line) }), INFO));
    expect(long.pages).toBeGreaterThan(1);
    expect(long.text).toContain('Сума за плащане: 1 440,00 EUR');
  });
});

// „Свали PDF“ makes the file at the click from the issued invoice: invoice 0000000034 of Фирма А ЕООД to
// Клиент Едно ООД, 1 консултация за 100,00 EUR + 20% ДДС = 120,00 EUR. The snapshot of the counterparty holds more than
// the invoice prints, as the one of module counterparties does.
const ISSUED: IssuedDocumentRecord = {
  kind: 'invoice',
  voidReason: null,
  reason: null,
  number: '0000000034',
  issueDate: '2026-12-09',
  taxEventDate: '2026-12-09',
  dueDate: null,
  paymentMethod: 'cash',
  orderReference: null,
  issuedByName: 'Мария Тестова',
  issuerSnapshot: {
    name: 'Фирма А ЕООД',
    eik: '203456783',
    vatNumber: 'BG203456783',
    street: 'ул. Примерна',
    streetNumber: '1',
    postalCode: '1000',
    city: 'София',
    country: 'BG',
    iban: 'BG21STSA93000012345678',
    bankName: 'Банка ДСК',
  },
  counterpartySnapshot: {
    type: 'bg_company',
    name: 'Клиент Едно ООД',
    eik: '999000113',
    vatNumber: 'BG999000113',
    street: 'ул. Тестова',
    streetNumber: '5',
    postalCode: '1000',
    city: 'София',
    country: 'BG',
    viesCheckedAt: '2026-12-09T08:55:00Z',
  },
  lines: [{ description: 'Консултация', unitCode: 'HUR', quantity: '1', unitPrice: '100', rateBp: 2000, netCents: 10000 }],
  netCents: 10000,
  vatCents: 2000,
  grossCents: 12000,
  currency: 'EUR',
  euro: null,
  note: null,
};
const VAT_20 = [{ vatTreatmentId: TREATMENT, title: '20%', vatRateBp: 2000, legalBasis: null, netCents: 10000, vatCents: 2000 }];

describe('the PDF is made at the click from what „Издай“ kept', () => {
  test('it prints the two sides of the snapshots and the sums of the invoice, and two downloads give the same file', async () => {
    const data = sheetDocumentOf(ISSUED, VAT_20, { corrects: null, basedOn: null });
    expect(data.recipient).toEqual({
      name: 'Клиент Едно ООД',
      eik: '999000113',
      vatNumber: 'BG999000113',
      address: 'ул. Тестова 5, 1000 София',
      country: 'BG',
    });
    expect(data.issuer).toMatchObject({ name: 'Фирма А ЕООД', vatNumber: 'BG203456783', iban: 'BG21STSA93000012345678' });

    const first = await renderDocumentPdf(documentSheet(data), INFO);
    const second = await renderDocumentPdf(documentSheet(sheetDocumentOf(ISSUED, VAT_20, { corrects: null, basedOn: null })), INFO);
    expect(Buffer.from(second).equals(Buffer.from(first))).toBe(true);
    const { text } = await read(first);
    for (const part of ['0000000034', 'Фирма А ЕООД', 'Клиент Едно ООД', 'BG999000113', 'Адрес: ул. Тестова 5, 1000 София', 'Сума за плащане: 120,00 EUR', 'Начин на плащане: В брой']) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
    // Paid in cash: no bank account, and no order when the client gave none.
    expect(text).not.toContain('IBAN');
    expect(text).not.toContain('Поръчка');
  });
});
