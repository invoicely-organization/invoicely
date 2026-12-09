// INV-219: the values of the form „Нова фактура“. The expected bodies and messages are those of the task (К2, К3, К8)
// and of the contract, written out by hand. INV-226: „Фактура №“ (К12–К14), the line as free text (К9–К11).
import { describe, expect, test } from 'vitest';
import type { Product } from '../../services/products';
import {
  draftErrors,
  draftOf,
  emptyLine,
  inDetails,
  issueCheckOf,
  issueErrors,
  lineWithProduct,
  lineWithText,
  newInvoiceValues,
  previewDraftOf,
  withoutUntouched,
  type InvoiceValues,
} from './invoice-values';

const TREATMENT = '019a0000-0000-7000-8000-000000000020';
const uslugi = { id: '019a0000-0000-7000-8000-000000000001', name: 'Консултантски услуги', unitCode: 'HUR', defaultUnitPrice: '100' } as Product;

const filled = (): InvoiceValues => ({
  ...newInvoiceValues('2026-11-30', '019a0000-0000-7000-8000-0000000000b1', '', TREATMENT),
  counterparty: { id: '019a0000-0000-7000-8000-0000000000c1', name: 'Клиент Едно ООД', identifier: 'BG999000113' },
  lines: [{ ...lineWithProduct(emptyLine(TREATMENT), uslugi), quantity: '10' }],
});

describe('К2: „Нова фактура“ opens with the date of today for the issue and the tax event', () => {
  test('К2 (INV-227 К7): both dates are the given day, no due date, no note, one empty line, the given account', () => {
    expect(newInvoiceValues('2026-11-30', 'acc', '', TREATMENT)).toEqual({
      counterparty: null,
      requestedNumber: '',
      issueDate: '2026-11-30',
      taxEventDate: '2026-11-30',
      dueDate: null,
      bankAccountId: 'acc',
      note: '',
      lines: [expect.objectContaining({ product: null, description: '', quantity: '1', unitCode: 'H87', unitPrice: null, vatTreatmentId: TREATMENT })],
    });
  });
});

describe('INV-227 К7, К10: the empty line', () => {
  const kunde = { ...lineWithText(emptyLine(TREATMENT), 'Консултантски услуги'), unitPrice: '100.00' };

  test('К10: an untouched line beside a filled one is left out of the draft', () => {
    const values: InvoiceValues = { ...filled(), lines: [emptyLine(TREATMENT), kunde, emptyLine(TREATMENT)] };
    expect(draftOf(values).lines).toEqual([
      { productId: null, description: 'Консултантски услуги', unitCode: 'H87', quantity: '1', unitPrice: '100.00', vatTreatmentId: TREATMENT },
    ]);
    expect(withoutUntouched(values.lines)).toEqual([kunde]);
  });

  test('К10: a line with only its quantity, unit or price changed is not untouched', () => {
    for (const changed of [{ quantity: '2' }, { unitCode: 'HUR' as const }, { unitPrice: '5.00' }, { quantity: null }]) {
      const line = { ...emptyLine(TREATMENT), ...changed };
      expect(draftOf({ ...filled(), lines: [line] }).lines, JSON.stringify(changed)).toHaveLength(1);
    }
  });

  test('К10: a lone untouched line is saved as no line, and „Издай“ says „Задължително поле“ under „Продукт или услуга“', () => {
    const values: InvoiceValues = { ...filled(), lines: [emptyLine(TREATMENT)] };
    expect(draftErrors(draftOf(values))).toEqual([]);
    expect(draftOf(values).lines).toEqual([]);
    expect(withoutUntouched(values.lines)).toEqual(values.lines);
    expect(issueErrors(issueCheckOf(values))).toContainEqual(expect.objectContaining({ path: 'lines.0.description', message: 'Задължително поле' }));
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
});

describe('INV-226: the line is free text, a product only when one is chosen', () => {
  test('К9: a new line starts with 1 and „бр.“', () => {
    expect(emptyLine(TREATMENT)).toMatchObject({ product: null, description: '', quantity: '1', unitCode: 'H87', unitPrice: null, vatTreatmentId: TREATMENT });
  });

  test('К10: „Разработка на софтуер“ typed and nothing chosen is the text of the line, with no product', () => {
    const line = lineWithText(emptyLine(TREATMENT), 'Разработка на софтуер');
    expect(line).toMatchObject({ description: 'Разработка на софтуер', product: null });
    expect(draftOf({ ...filled(), lines: [line] }).lines[0]).toMatchObject({ productId: null, description: 'Разработка на софтуер' });
  });

  test('К11: a chosen product stays while its name is the text; another text is a new line', () => {
    const chosen = lineWithProduct(emptyLine(TREATMENT), uslugi);
    expect(lineWithText(chosen, 'Консултантски услуги').product).toBe(uslugi);
    expect(lineWithText(chosen, 'Консултантски услуги по AI').product).toBeNull();
  });
});

describe('INV-226: „Фактура №“ goes into the draft', () => {
  test('К13: 32 is sent as written; the api pads it and checks it at „Издай“', () => {
    expect(draftOf({ ...filled(), requestedNumber: ' 32 ' }).requestedNumber).toBe('32');
  });

  test('К12: an empty field sends null: „Издай“ takes the next number or the suggestion', () => {
    expect(draftOf(filled()).requestedNumber).toBeNull();
  });

  test('К13: a number that is not 1 to 10 digits is refused on its field by the contract', () => {
    expect(draftErrors(draftOf({ ...filled(), requestedNumber: 'abc' })).map((error) => error.path)).toEqual(['requestedNumber']);
  });
});

describe('the body of a draft', () => {
  test('the values go into the fields of the contract, in euro', () => {
    expect(draftOf(filled())).toEqual({
      counterpartyId: '019a0000-0000-7000-8000-0000000000c1',
      requestedNumber: null,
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
    expect(draftErrors(draftOf(newInvoiceValues('2026-11-30', null, '', TREATMENT)))).toEqual([]);
  });

  test('the sums are asked with 0 for an empty quantity or price', () => {
    const draft = draftOf({ ...filled(), lines: [{ ...emptyLine(TREATMENT), quantity: null, unitPrice: null }] });
    expect(previewDraftOf(draft).lines[0]).toMatchObject({ quantity: '0', unitPrice: '0' });
  });
});

describe('К8: what stops „Издай“', () => {
  test('К8: no counterparty and no lines: „Избери контрагент“ and „Добави поне един ред“', () => {
    const errors = issueErrors(draftOf(newInvoiceValues('2026-11-30', null, '', TREATMENT)));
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
  test('the dates, the account and the note are details; К9: the text and the unit of a line are on its row', () => {
    for (const path of ['issueDate', 'taxEventDate', 'dueDate', 'bankAccountId', 'note']) expect(inDetails(path), path).toBe(true);
    for (const path of ['counterpartyId', 'requestedNumber', 'lines', 'lines.0.description', 'lines.2.unitCode', 'lines.0.quantity', 'lines.0.unitPrice']) {
      expect(inDetails(path), path).toBe(false);
    }
  });
});
