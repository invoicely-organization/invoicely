// INV-219: the values of the form „Нова фактура“. The expected bodies and messages are those of the task (К2, К3, К8)
// and of the contract, written out by hand.
import { describe, expect, test } from 'vitest';
import type { Product } from '../../services/products';
import { draftErrors, draftOf, emptyLine, inDetails, issueErrors, lineWithProduct, newInvoiceValues, previewDraftOf, priceWithCents, type InvoiceValues } from './invoice-values';

const TREATMENT = '019a0000-0000-7000-8000-000000000020';
const uslugi = { id: '019a0000-0000-7000-8000-000000000001', name: 'Консултантски услуги', unitCode: 'HUR', defaultUnitPrice: '100' } as Product;

const filled = (): InvoiceValues => ({
  ...newInvoiceValues('2026-11-30', '019a0000-0000-7000-8000-0000000000b1'),
  counterparty: { id: '019a0000-0000-7000-8000-0000000000c1', name: 'Клиент Едно ООД', identifier: 'BG999000113' },
  lines: [{ ...lineWithProduct(emptyLine(TREATMENT), uslugi), quantity: '10' }],
});

describe('К2: „Нова фактура“ opens with the date of today for the issue and the tax event', () => {
  test('К2: both dates are the given day, no due date, no note, no lines, the given account', () => {
    expect(newInvoiceValues('2026-11-30', 'acc')).toEqual({
      counterparty: null,
      issueDate: '2026-11-30',
      taxEventDate: '2026-11-30',
      dueDate: null,
      bankAccountId: 'acc',
      note: '',
      lines: [],
    });
  });
});

describe('К3: a line takes its description, unit and price from the product', () => {
  test('К3: „Консултантски услуги“ gives the name, „час“ and 100,00', () => {
    const line = lineWithProduct(emptyLine(TREATMENT), uslugi);
    expect(line).toMatchObject({ description: 'Консултантски услуги', unitCode: 'HUR', unitPrice: '100.00', quantity: '1', vatTreatmentId: TREATMENT });
  });

  test('a product without a price leaves the typed price', () => {
    const typed = { ...emptyLine(TREATMENT), unitPrice: '55.50' };
    expect(lineWithProduct(typed, { ...uslugi, defaultUnitPrice: null }).unitPrice).toBe('55.50');
  });

  test('a price is shown with its cents and never rounded', () => {
    expect(priceWithCents('200')).toBe('200.00');
    expect(priceWithCents('0.5')).toBe('0.50');
    expect(priceWithCents('0.1234')).toBe('0.1234');
  });
});

describe('the body of a draft', () => {
  test('the values go into the fields of the contract, in euro', () => {
    expect(draftOf(filled())).toEqual({
      counterpartyId: '019a0000-0000-7000-8000-0000000000c1',
      issueDate: '2026-11-30',
      taxEventDate: '2026-11-30',
      dueDate: null,
      currency: 'EUR',
      bankAccountId: '019a0000-0000-7000-8000-0000000000b1',
      note: null,
      lines: [{ productId: uslugi.id, description: 'Консултантски услуги', unitCode: 'HUR', quantity: '10', unitPrice: '100.00', vatTreatmentId: TREATMENT }],
    });
  });

  test('a draft without a counterparty and lines is saved as it is', () => {
    expect(draftErrors(draftOf(newInvoiceValues('2026-11-30', null)))).toEqual([]);
  });

  test('the sums are asked with 0 for an empty quantity or price', () => {
    const draft = draftOf({ ...filled(), lines: [{ ...emptyLine(TREATMENT), quantity: null, unitPrice: null }] });
    expect(previewDraftOf(draft).lines[0]).toMatchObject({ quantity: '0', unitPrice: '0' });
  });
});

describe('К8: what stops „Издай“', () => {
  test('К8: no counterparty and no lines: „Избери контрагент“ and „Добави поне един ред“', () => {
    const errors = issueErrors(draftOf(newInvoiceValues('2026-11-30', null)));
    expect(errors).toContainEqual(expect.objectContaining({ path: 'counterpartyId', message: 'Избери контрагент' }));
    expect(errors).toContainEqual(expect.objectContaining({ path: 'lines', message: 'Добави поне един ред' }));
  });

  test('К8: a quantity of 0: „Количеството е по-голямо от 0“ at its line', () => {
    const values = filled();
    const errors = issueErrors(draftOf({ ...values, lines: values.lines.map((line) => ({ ...line, quantity: '0' })) }));
    expect(errors).toEqual([expect.objectContaining({ path: 'lines.0.quantity', message: 'Количеството е по-голямо от 0' })]);
  });

  test('К8: a filled invoice has nothing that stops it', () => {
    expect(issueErrors(draftOf(filled()))).toEqual([]);
  });
});

describe('the collapsed details', () => {
  test('the dates, the account, the note, and the description and the unit of a line are details', () => {
    for (const path of ['issueDate', 'taxEventDate', 'dueDate', 'bankAccountId', 'note', 'lines.0.description', 'lines.2.unitCode']) expect(inDetails(path), path).toBe(true);
    for (const path of ['counterpartyId', 'lines', 'lines.0.quantity', 'lines.0.unitPrice']) expect(inDetails(path), path).toBe(false);
  });
});
