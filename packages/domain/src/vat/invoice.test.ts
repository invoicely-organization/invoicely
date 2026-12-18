// The rules of an issued invoice that need no database. The expected numbers come from a worked example (1 200,00 €,
// 240,00 €, 1 440,00 €) and from the law (ЗДДС чл. 113, ал. 4: five days from the tax event), written by hand.
import { describe, expect, test } from 'vitest';
import { invoiceAccountingPeriod, invoiceEuroTotals, invoiceTotals, invoiceVatPeriod, lateInvoiceDays, missingIssuerInvoiceData, missingRecipientInvoiceData, vatNumberWithoutRegistrationDate } from './index.ts';

const STANDARD = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c51';
const REDUCED = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c52';
const EU_SERVICES = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c53';

describe('the VAT of an invoice is worked out once for each treatment (ADR-0006)', () => {
  test('three lines of 3 × 0,33 € at 20% give a base of 2,97 € and 0,59 € of VAT, not 0,60 €', () => {
    // By hand: 3 × 0,33 = 0,99 a line; 3 × 0,99 = 2,97; 20% of 2,97 is 0,594, so 0,59. A line alone is 0,198, so 0,20,
    // and three of them would be 0,60.
    const line = { quantity: '3', unitPrice: '0.33', vatTreatmentId: STANDARD, rateBp: 2000 };
    const totals = invoiceTotals([line, line, line]);
    expect(totals.lines).toEqual([{ netCents: 99 }, { netCents: 99 }, { netCents: 99 }]);
    expect(totals.byTreatment).toEqual([{ vatTreatmentId: STANDARD, rateBp: 2000, netCents: 297, vatCents: 59 }]);
    expect(totals.netCents).toBe(297);
    expect(totals.vatCents).toBe(59);
    expect(totals.grossCents).toBe(356);
  });

  test('„Консултантски услуги“ 10 × 100 and „Лаптоп“ 1 × 200 at 20% give 1 200,00 €, 240,00 € and 1 440,00 €', () => {
    const totals = invoiceTotals([
      { quantity: '10', unitPrice: '100', vatTreatmentId: STANDARD, rateBp: 2000 },
      { quantity: '1', unitPrice: '200', vatTreatmentId: STANDARD, rateBp: 2000 },
    ]);
    expect(totals.lines).toEqual([{ netCents: 100000 }, { netCents: 20000 }]);
    expect(totals.netCents).toBe(120000);
    expect(totals.vatCents).toBe(24000);
    expect(totals.grossCents).toBe(144000);
    expect(totals.byTreatment).toEqual([{ vatTreatmentId: STANDARD, rateBp: 2000, netCents: 120000, vatCents: 24000 }]);
  });

  test('a document with two treatments has a base and a VAT for each, in the order the treatments first appear', () => {
    // By hand: 9% of 100,50 is 9,045, so 9,05. Three lines of 0,02 € at 20% are 0,06 €, and 20% of it is 0,012, so
    // 0,01; rounded on each line it would be 0.
    const totals = invoiceTotals([
      { quantity: '1', unitPrice: '100.50', vatTreatmentId: REDUCED, rateBp: 900 },
      { quantity: '1', unitPrice: '0.02', vatTreatmentId: STANDARD, rateBp: 2000 },
      { quantity: '1', unitPrice: '0.02', vatTreatmentId: STANDARD, rateBp: 2000 },
      { quantity: '1', unitPrice: '0.02', vatTreatmentId: STANDARD, rateBp: 2000 },
    ]);
    expect(totals.byTreatment).toEqual([
      { vatTreatmentId: REDUCED, rateBp: 900, netCents: 10050, vatCents: 905 },
      { vatTreatmentId: STANDARD, rateBp: 2000, netCents: 6, vatCents: 1 },
    ]);
    expect(totals.netCents).toBe(10056);
    expect(totals.vatCents).toBe(906);
    expect(totals.grossCents).toBe(10962);
  });

  test('a treatment without a rate has a base and no VAT: 1 000,00 € to a company of the EU and 100,00 € at 20%', () => {
    const totals = invoiceTotals([
      { quantity: '1', unitPrice: '1000', vatTreatmentId: EU_SERVICES, rateBp: null },
      { quantity: '1', unitPrice: '100', vatTreatmentId: STANDARD, rateBp: 2000 },
    ]);
    expect(totals.byTreatment).toEqual([
      { vatTreatmentId: EU_SERVICES, rateBp: null, netCents: 100000, vatCents: 0 },
      { vatTreatmentId: STANDARD, rateBp: 2000, netCents: 10000, vatCents: 2000 },
    ]);
    expect([totals.netCents, totals.vatCents, totals.grossCents]).toEqual([110000, 2000, 112000]);
  });

  test('an invoice without lines is zero', () => {
    expect(invoiceTotals([])).toEqual({ lines: [], netCents: 0, vatCents: 0, grossCents: 0, byTreatment: [] });
  });
});

describe('the sums in euro of an invoice in another currency: each treatment by itself, the total their sum (ADR-0006)', () => {
  // The rate of the ECB for the dollar on 15.12.2026: 1.0733 USD for a euro.
  const USD = '1.0733';

  test('50,00 USD at 20%: the base is 46,59 € and the VAT 9,32 €, so the total is 55,91 €, not the 55,90 € of 60,00 USD', () => {
    // By hand: 50 / 1.0733 = 46,5853, so 46,59; 10 / 1.0733 = 9,3171, so 9,32; 46,59 + 9,32 = 55,91. The total turned
    // by itself would be 60 / 1.0733 = 55,9024, so 55,90: the journals add the base and the VAT and would not agree.
    const totals = invoiceTotals([{ quantity: '1', unitPrice: '50', vatTreatmentId: STANDARD, rateBp: 2000 }]);
    expect(invoiceEuroTotals(totals, USD)).toEqual({
      lines: [{ netEurCents: 4659 }],
      byTreatment: [{ vatTreatmentId: STANDARD, netEurCents: 4659, vatEurCents: 932 }],
      netEurCents: 4659,
      vatEurCents: 932,
      grossEurCents: 5591,
    });
  });

  test('two treatments: 40 hours × 70 USD without VAT and 50,00 USD at 20% are 2 608,78 € and 46,59 € + 9,32 €', () => {
    // By hand: 2 800 / 1.0733 = 2 608,7767, so 2 608,78; the bases 2 608,78 + 46,59 = 2 655,37; with the VAT 2 664,69.
    const totals = invoiceTotals([
      { quantity: '40', unitPrice: '70', vatTreatmentId: EU_SERVICES, rateBp: null },
      { quantity: '1', unitPrice: '50', vatTreatmentId: STANDARD, rateBp: 2000 },
    ]);
    expect(invoiceEuroTotals(totals, USD)).toEqual({
      lines: [{ netEurCents: 260_878 }, { netEurCents: 4659 }],
      byTreatment: [
        { vatTreatmentId: EU_SERVICES, netEurCents: 260_878, vatEurCents: 0 },
        { vatTreatmentId: STANDARD, netEurCents: 4659, vatEurCents: 932 },
      ],
      netEurCents: 265_537,
      vatEurCents: 932,
      grossEurCents: 266_469,
    });
  });

  test('the base of a treatment is turned once, not line by line: three lines of 0,50 USD are 1,40 €, not three times 0,47 €', () => {
    // By hand: 1,50 / 1.0733 = 1,3976, so 1,40; a line alone is 0,4659, so 0,47, and three of them would be 1,41.
    const line = { quantity: '1', unitPrice: '0.5', vatTreatmentId: EU_SERVICES, rateBp: null };
    const euro = invoiceEuroTotals(invoiceTotals([line, line, line]), USD);
    expect(euro.lines).toEqual([{ netEurCents: 47 }, { netEurCents: 47 }, { netEurCents: 47 }]);
    expect(euro.byTreatment).toEqual([{ vatTreatmentId: EU_SERVICES, netEurCents: 140, vatEurCents: 0 }]);
    expect(euro.grossEurCents).toBe(140);
  });
});

describe('an invoice issued more than 5 days after the tax event is late (чл. 113, ал. 4 ЗДДС)', () => {
  test('tax event 20.11.2026, issued 30.11.2026: 10 days', () => {
    expect(lateInvoiceDays('2026-11-30', '2026-11-20')).toBe(10);
  });

  test('the fifth day is in time, the sixth is late', () => {
    expect(lateInvoiceDays('2026-11-25', '2026-11-20')).toBeNull();
    expect(lateInvoiceDays('2026-11-26', '2026-11-20')).toBe(6);
  });

  test('issued on the day of the tax event is in time', () => {
    expect(lateInvoiceDays('2026-11-30', '2026-11-30')).toBeNull();
  });
});

describe('the VAT month of an issued invoice', () => {
  test('issued in time, it is the month of the issue', () => {
    expect(invoiceVatPeriod('2026-11-30', '2026-11-30')).toBe('2026-11');
    expect(invoiceVatPeriod('2026-12-02', '2026-11-28')).toBe('2026-12');
  });

  test('issued late, it is the month of the tax event', () => {
    expect(invoiceVatPeriod('2026-12-10', '2026-11-20')).toBe('2026-11');
  });
});

describe('the data of the recipient an invoice carries (ЗДДС чл. 114, ал. 1, т. 7)', () => {
  test('„Клиент Две ЕООД“ without an address lacks the street and the city', () => {
    expect(missingRecipientInvoiceData({ name: 'Клиент Две ЕООД', street: null, city: null })).toEqual(['street', 'city']);
  });

  test('„Клиент Едно ООД“ with ул. Тестова, София lacks nothing', () => {
    expect(missingRecipientInvoiceData({ name: 'Клиент Едно ООД', street: 'ул. Тестова', city: 'София' })).toEqual([]);
  });

  test('blank is missing', () => {
    expect(missingRecipientInvoiceData({ name: ' ', street: 'ул. Тестова', city: '' })).toEqual(['name', 'city']);
  });
});

describe('ISSUER_DATA_MISSING: the data of the company an invoice carries (ЗДДС чл. 114, ал. 1, т. 4 и 5)', () => {
  const FULL = {
    name: 'Фирма А ЕООД',
    eik: '200000001',
    street: 'ул. Тестова',
    city: 'Пловдив',
    postalCode: '4000',
    country: 'BG',
    vatNumber: 'BG200000001',
    vatRegisteredFrom: '2026-01-01',
  };

  test('a company with every field lacks nothing', () => {
    expect(missingIssuerInvoiceData(FULL)).toEqual([]);
  });

  test('without a city and a postal code it lacks „град“ and „пощенски код“, in the order of the message', () => {
    expect(missingIssuerInvoiceData({ ...FULL, postalCode: null, city: null })).toEqual(['city', 'postalCode']);
  });

  test('the VAT number is asked only of a company registered for VAT', () => {
    expect(missingIssuerInvoiceData({ ...FULL, vatNumber: null })).toEqual(['vatNumber']);
    expect(missingIssuerInvoiceData({ ...FULL, vatNumber: null, vatRegisteredFrom: null })).toEqual([]);
  });

  test('blank is missing', () => {
    expect(missingIssuerInvoiceData({ ...FULL, name: ' ', street: '' })).toEqual(['name', 'street']);
  });
  test('a VAT number without the date of the registration is told apart: the number alone does not say from when', () => {
    expect(vatNumberWithoutRegistrationDate({ vatNumber: 'BG208324668', vatRegisteredFrom: null })).toBe(true);
    expect(vatNumberWithoutRegistrationDate({ vatNumber: 'BG208324668', vatRegisteredFrom: '2025-06-05' })).toBe(false);
    expect(vatNumberWithoutRegistrationDate({ vatNumber: ' ', vatRegisteredFrom: null })).toBe(false);
  });
});

describe('invoiceAccountingPeriod: the accounting month of an issued invoice', () => {
  test('it is the month of the tax event, also for an invoice issued in the next month', () => {
    expect(invoiceAccountingPeriod('2026-11-30')).toBe('2026-11');
    expect(invoiceAccountingPeriod('2026-10-31')).toBe('2026-10');
  });
});
