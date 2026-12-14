// INV-219 К3, К10, К11: the rules of an issued invoice that need no database. The expected numbers are of the task
// (К3: 1 200,00 €, 240,00 €, 1 440,00 €) and of the law (ЗДДС чл. 113, ал. 4: five days from the tax event), written
// by hand.
import { describe, expect, test } from 'vitest';
import { invoiceAccountingPeriod, invoiceTotals, invoiceVatPeriod, lateInvoiceDays, missingIssuerInvoiceData, missingRecipientInvoiceData } from './index.ts';

const STANDARD = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c51';
const REDUCED = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c52';

describe('К3: the sums of an invoice are the sums of its lines', () => {
  test('К3: „Консултантски услуги“ 10 × 100 and „Лаптоп“ 1 × 200 at 20% give 1 200,00 €, 240,00 € and 1 440,00 €', () => {
    const totals = invoiceTotals([
      { quantity: '10', unitPrice: '100', vatTreatmentId: STANDARD, rateBp: 2000 },
      { quantity: '1', unitPrice: '200', vatTreatmentId: STANDARD, rateBp: 2000 },
    ]);
    expect(totals.lines).toEqual([
      { netCents: 100000, vatCents: 20000, grossCents: 120000 },
      { netCents: 20000, vatCents: 4000, grossCents: 24000 },
    ]);
    expect(totals.netCents).toBe(120000);
    expect(totals.vatCents).toBe(24000);
    expect(totals.grossCents).toBe(144000);
    expect(totals.byTreatment).toEqual([{ vatTreatmentId: STANDARD, rateBp: 2000, netCents: 120000, vatCents: 24000 }]);
  });

  test('К3: the VAT is rounded on each line, and the rows by treatment come in the order the treatments first appear', () => {
    // 0,02 € at 20% is 0 on each of the three lines; summed first it would be 0,06 € and 0,01 € of VAT.
    const totals = invoiceTotals([
      { quantity: '1', unitPrice: '100.50', vatTreatmentId: REDUCED, rateBp: 900 },
      { quantity: '1', unitPrice: '0.02', vatTreatmentId: STANDARD, rateBp: 2000 },
      { quantity: '1', unitPrice: '0.02', vatTreatmentId: STANDARD, rateBp: 2000 },
      { quantity: '1', unitPrice: '0.02', vatTreatmentId: STANDARD, rateBp: 2000 },
    ]);
    expect(totals.byTreatment).toEqual([
      { vatTreatmentId: REDUCED, rateBp: 900, netCents: 10050, vatCents: 905 },
      { vatTreatmentId: STANDARD, rateBp: 2000, netCents: 6, vatCents: 0 },
    ]);
    expect(totals.netCents).toBe(10056);
    expect(totals.vatCents).toBe(905);
    expect(totals.grossCents).toBe(10961);
  });

  test('К3: an invoice without lines is zero', () => {
    expect(invoiceTotals([])).toEqual({ lines: [], netCents: 0, vatCents: 0, grossCents: 0, byTreatment: [] });
  });
});

describe('К10: an invoice issued more than 5 days after the tax event is late (чл. 113, ал. 4 ЗДДС)', () => {
  test('К10: tax event 20.11.2026, issued 30.11.2026: 10 days', () => {
    expect(lateInvoiceDays('2026-11-30', '2026-11-20')).toBe(10);
  });

  test('К10: the fifth day is in time, the sixth is late', () => {
    expect(lateInvoiceDays('2026-11-25', '2026-11-20')).toBeNull();
    expect(lateInvoiceDays('2026-11-26', '2026-11-20')).toBe(6);
  });

  test('К10: issued on the day of the tax event is in time', () => {
    expect(lateInvoiceDays('2026-11-30', '2026-11-30')).toBeNull();
  });
});

describe('К5: the VAT month of an issued invoice', () => {
  test('К5: issued in time, it is the month of the issue', () => {
    expect(invoiceVatPeriod('2026-11-30', '2026-11-30')).toBe('2026-11');
    expect(invoiceVatPeriod('2026-12-02', '2026-11-28')).toBe('2026-12');
  });

  test('К10: issued late, it is the month of the tax event', () => {
    expect(invoiceVatPeriod('2026-12-10', '2026-11-20')).toBe('2026-11');
  });
});

describe('К11: the data of the recipient an invoice carries (ЗДДС чл. 114, ал. 1, т. 7)', () => {
  test('К11: „Клиент Две ЕООД“ without an address lacks the street and the city', () => {
    expect(missingRecipientInvoiceData({ name: 'Клиент Две ЕООД', street: null, city: null })).toEqual(['street', 'city']);
  });

  test('К11: „Клиент Едно ООД“ with ул. Тестова, София lacks nothing', () => {
    expect(missingRecipientInvoiceData({ name: 'Клиент Едно ООД', street: 'ул. Тестова', city: 'София' })).toEqual([]);
  });

  test('К11: blank is missing', () => {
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
});

describe('invoiceAccountingPeriod: the accounting month of an issued invoice', () => {
  test('it is the month of the tax event, also for an invoice issued in the next month', () => {
    expect(invoiceAccountingPeriod('2026-11-30')).toBe('2026-11');
    expect(invoiceAccountingPeriod('2026-10-31')).toBe('2026-10');
  });
});
