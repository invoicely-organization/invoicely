// INV-219 К6: the PDF of an issued invoice carries its data. The file is drawn from fixed data and read back with
// pdf-parse, as the samples are (apps/api/scripts/samples/samples.test.ts).
import { PDFParse } from 'pdf-parse';
import { describe, expect, test } from 'vitest';
import { type InvoicePdfData, renderInvoicePdf } from './invoice-pdf.ts';
import { type IssuedInvoiceRecord, invoicePdfDataOf } from './invoice-snapshots.ts';

const TREATMENT = '0193a000-0000-7000-8000-000000000001';

const INVOICE: InvoicePdfData = {
  number: '0000000150',
  issueDate: '2026-11-30',
  taxEventDate: '2026-11-30',
  dueDate: '2026-12-14',
  issuedAt: new Date('2026-11-30T08:00:00Z'),
  issuedByName: 'Мария Тестова',
  issuer: {
    name: 'Фирма А ЕООД',
    eik: '203456783',
    vatNumber: 'BG203456783',
    address: 'ул. Примерна 1, 1000 София',
    country: 'BG',
    iban: 'BG21STSA93000012345678',
    bankName: 'Банка ДСК',
  },
  recipient: { name: 'Клиент Едно ООД', eik: '999000113', vatNumber: 'BG999000113', address: 'ул. Тестова 5, 1000 София', country: 'BG' },
  lines: [
    { description: 'Консултантски услуги', unitCode: 'HUR', quantity: '10', unitPrice: '100', rateBp: 2000, netCents: 100000 },
    { description: 'Лаптоп', unitCode: 'H87', quantity: '1', unitPrice: '200', rateBp: 2000, netCents: 20000 },
  ],
  vatBreakdown: [{ vatTreatmentId: TREATMENT, title: '20%', vatRateBp: 2000, legalBasis: null, netCents: 120000, vatCents: 24000 }],
  netCents: 120000,
  vatCents: 24000,
  grossCents: 144000,
  note: 'Благодарим ви.',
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

describe('К6: the PDF of an issued invoice', () => {
  test('К6: it has „ФАКТУРА“, the number, the two sides, the VAT number of the recipient, the sum and the IBAN', async () => {
    const { text, pages } = await read(await renderInvoicePdf(INVOICE));
    for (const part of ['ФАКТУРА', '0000000150', 'Фирма А ЕООД', 'Клиент Едно ООД', 'BG999000113', '1 440,00', 'BG21STSA93000012345678']) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
    expect(pages).toBe(1);
  });

  test('it has what an invoice carries by ЗДДС чл. 114: the dates, the lines with quantity, price and rate, the base and the tax', async () => {
    const { text } = await read(await renderInvoicePdf(INVOICE));
    for (const part of [
      'ОРИГИНАЛ',
      'Дата на издаване: 30.11.2026',
      'Дата на данъчното събитие: 30.11.2026',
      'Срок за плащане: 14.12.2026',
      'ЕИК: 203456783',
      'ДДС №: BG203456783',
      'Адрес: ул. Тестова 5, 1000 София',
      'Консултантски услуги',
      '100,00',
      '20%',
      '1 000,00',
      'Данъчна основа: 1 200,00',
      'ДДС 20%: 240,00',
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
      await renderInvoicePdf({
        ...INVOICE,
        issuer: { ...INVOICE.issuer, iban: null, bankName: null },
        lines: [{ description: 'Услуга', unitCode: 'H87', quantity: '1', unitPrice: '100', rateBp: null, netCents: 10000 }],
        vatBreakdown: [
          { vatTreatmentId: TREATMENT, title: 'Обратно начисляване', vatRateBp: null, legalBasis: 'чл. 21, ал. 2 ЗДДС', netCents: 10000, vatCents: 0 },
        ],
        netCents: 10000,
        vatCents: 0,
        grossCents: 10000,
      }),
    );
    expect(text).toContain('Основание: чл. 21, ал. 2 ЗДДС');
    expect(text).not.toContain('IBAN');
  });

  test('the same invoice gives the same file, dated at the moment of „Издай“, and 200 lines go on to more pages', async () => {
    const first = await renderInvoicePdf(INVOICE);
    expect(Buffer.from(await renderInvoicePdf(INVOICE)).equals(Buffer.from(first))).toBe(true);
    expect((await read(first)).created.slice(0, 10)).toBe('D:20261130');

    const line = INVOICE.lines[0];
    if (line === undefined) throw new Error('the invoice of the test has no line');
    const long = await read(await renderInvoicePdf({ ...INVOICE, lines: Array.from({ length: 200 }, () => line) }));
    expect(long.pages).toBeGreaterThan(1);
    expect(long.text).toContain('Сума за плащане: 1 440,00 EUR');
  });
});

// INV-228 К9: „Свали PDF“ makes the file at the click from the issued invoice: invoice 0000000034 of Фирма А ЕООД to
// Клиент Едно ООД, 1 консултация за 100,00 EUR + 20% ДДС = 120,00 EUR. The snapshot of the counterparty holds more than
// the invoice prints, as the one of module counterparties does.
const ISSUED: IssuedInvoiceRecord = {
  number: '0000000034',
  issueDate: '2026-12-09',
  taxEventDate: '2026-12-09',
  dueDate: null,
  issuedAt: new Date('2026-12-09T09:00:00Z'),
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
  note: null,
};
const VAT_20 = [{ vatTreatmentId: TREATMENT, title: '20%', vatRateBp: 2000, legalBasis: null, netCents: 10000, vatCents: 2000 }];

describe('INV-228 К9: the PDF is made at the click from what „Издай“ kept', () => {
  test('К9: it prints the two sides of the snapshots and the sums of the invoice, and two downloads give the same file', async () => {
    const data = invoicePdfDataOf(ISSUED, VAT_20);
    expect(data.recipient).toEqual({
      name: 'Клиент Едно ООД',
      eik: '999000113',
      vatNumber: 'BG999000113',
      address: 'ул. Тестова 5, 1000 София',
      country: 'BG',
    });
    expect(data.issuer).toMatchObject({ name: 'Фирма А ЕООД', vatNumber: 'BG203456783', iban: 'BG21STSA93000012345678' });

    const first = await renderInvoicePdf(data);
    const second = await renderInvoicePdf(invoicePdfDataOf(ISSUED, VAT_20));
    expect(Buffer.from(second).equals(Buffer.from(first))).toBe(true);
    const { text } = await read(first);
    for (const part of ['0000000034', 'Фирма А ЕООД', 'Клиент Едно ООД', 'BG999000113', 'Адрес: ул. Тестова 5, 1000 София', 'Сума за плащане: 120,00 EUR']) {
      expect(text, `the PDF has no „${part}“`).toContain(part);
    }
  });
});
