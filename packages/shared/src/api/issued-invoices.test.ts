// INV-219: the contract of the issued invoices. The texts are the ones of the criteria of the task, copied by hand.
import { describe, expect, test } from 'vitest';
import { fieldErrorsOf } from './errors.ts';
import {
  alreadyIssuedMessage,
  counterpartyDataMissingMessage,
  invoiceDateOutOfOrderMessage,
  issuableInvoiceSchema,
  issuedInvoicePdfSchema,
  issuerDataMissingMessage,
  lateInvoiceMessage,
  saveIssuedInvoiceSchema,
} from './issued-invoices.ts';
import { routes } from './routes.ts';

const COUNTERPARTY = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c51';
const TREATMENT = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c52';
const ACCOUNT = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c53';

const LINE = { productId: null, description: 'Консултантски услуги', unitCode: 'HUR', quantity: '10', unitPrice: '100', vatTreatmentId: TREATMENT };
const INVOICE = {
  counterpartyId: COUNTERPARTY,
  issueDate: '2026-11-30',
  taxEventDate: '2026-11-30',
  dueDate: null,
  currency: 'EUR',
  bankAccountId: ACCOUNT,
  note: null,
  lines: [LINE],
};

function messagesOf(schema: typeof saveIssuedInvoiceSchema | typeof issuableInvoiceSchema, input: unknown): Record<string, string> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return {};
  return Object.fromEntries(fieldErrorsOf(schema, parsed.error.issues, input).map((f) => [f.path, f.message]));
}

describe('К4: a draft is saved as it is', () => {
  test('К4: an invoice with a counterparty and lines passes', () => {
    expect(saveIssuedInvoiceSchema.safeParse(INVOICE).success).toBe(true);
  });

  test('К4: a draft without a counterparty, without lines and with quantity 0 passes too', () => {
    expect(saveIssuedInvoiceSchema.safeParse({ ...INVOICE, counterpartyId: null, lines: [] }).success).toBe(true);
    expect(saveIssuedInvoiceSchema.safeParse({ ...INVOICE, lines: [{ ...LINE, quantity: '0', description: '' }] }).success).toBe(true);
  });

  test('К2: the currency is the euro', () => {
    expect(saveIssuedInvoiceSchema.safeParse({ ...INVOICE, currency: 'USD' }).success).toBe(false);
  });

  test('К4: a quantity or a price as a number, with a comma or with 5 decimals is refused', () => {
    expect(saveIssuedInvoiceSchema.safeParse({ ...INVOICE, lines: [{ ...LINE, quantity: 10 }] }).success).toBe(false);
    expect(saveIssuedInvoiceSchema.safeParse({ ...INVOICE, lines: [{ ...LINE, quantity: '1,5' }] }).success).toBe(false);
    expect(saveIssuedInvoiceSchema.safeParse({ ...INVOICE, lines: [{ ...LINE, unitPrice: '0.12345' }] }).success).toBe(false);
    expect(saveIssuedInvoiceSchema.safeParse({ ...INVOICE, lines: [{ ...LINE, unitPrice: '-1' }] }).success).toBe(false);
  });

  test('К4: the tax event is not after the issue, and the payment term not before it', () => {
    expect(messagesOf(saveIssuedInvoiceSchema, { ...INVOICE, taxEventDate: '2026-12-01' })).toEqual({
      taxEventDate: 'Датата на данъчното събитие не може да е след датата на издаване. При аванс въведи датата на плащането.',
    });
    expect(messagesOf(saveIssuedInvoiceSchema, { ...INVOICE, dueDate: '2026-11-29' })).toEqual({
      dueDate: 'Срокът за плащане не може да е преди датата на издаване',
    });
  });

  test('К4: a note is up to 500 characters and an invoice up to 200 lines', () => {
    expect(saveIssuedInvoiceSchema.safeParse({ ...INVOICE, note: 'а'.repeat(500) }).success).toBe(true);
    expect(saveIssuedInvoiceSchema.safeParse({ ...INVOICE, note: 'а'.repeat(501) }).success).toBe(false);
    expect(saveIssuedInvoiceSchema.safeParse({ ...INVOICE, lines: Array.from({ length: 201 }, () => LINE) }).success).toBe(false);
  });
});

describe('К8: what an invoice needs to be issued', () => {
  test('К8: without a counterparty and without lines: „Избери контрагент“ and „Добави поне един ред“', () => {
    expect(messagesOf(issuableInvoiceSchema, { ...INVOICE, counterpartyId: null, lines: [] })).toEqual({
      counterpartyId: 'Избери контрагент',
      lines: 'Добави поне един ред',
    });
  });

  test('К8: a line with quantity 0: „Количеството е по-голямо от 0“', () => {
    expect(messagesOf(issuableInvoiceSchema, { ...INVOICE, lines: [LINE, { ...LINE, quantity: '0' }] })).toEqual({
      'lines.1.quantity': 'Количеството е по-голямо от 0',
    });
    expect(messagesOf(issuableInvoiceSchema, { ...INVOICE, lines: [{ ...LINE, quantity: '0.0000' }] })).toEqual({
      'lines.0.quantity': 'Количеството е по-голямо от 0',
    });
  });

  test('К8: a line without a description is refused', () => {
    expect(messagesOf(issuableInvoiceSchema, { ...INVOICE, lines: [{ ...LINE, description: ' ' }] })).toEqual({
      'lines.0.description': 'Задължително поле',
    });
  });

  test('К5: the invoice of the criterion can be issued', () => {
    expect(issuableInvoiceSchema.safeParse(INVOICE).success).toBe(true);
  });
});

describe('the texts of the criteria', () => {
  test('К13: „Фактурата вече е издадена с № 0000000152“', () => {
    expect(alreadyIssuedMessage('0000000152')).toBe('Фактурата вече е издадена с № 0000000152');
  });

  test('К9: the order of the dates', () => {
    expect(invoiceDateOutOfOrderMessage('0000000150', '2026-11-30')).toBe(
      'Последният документ в поредицата е 0000000150 от 30.11.2026. Датата на издаване не може да е преди нея.',
    );
  });

  test('К10: the late invoice', () => {
    expect(lateInvoiceMessage(10)).toBe('Фактурата се издава 10 дни след данъчното събитие; срокът е 5 дни (чл. 113, ал. 4 ЗДДС)');
  });

  test('К11: the missing data of the counterparty and of the company', () => {
    expect(counterpartyDataMissingMessage(['street', 'city'])).toBe('На контрагента липсват данни за фактура: улица, град');
    expect(issuerDataMissingMessage(['city', 'postalCode'])).toBe('На фирмата липсват данни за фактура: град, пощенски код');
  });
});

describe('К6: the answer for the PDF', () => {
  test('К6: the file of the invoice by its number, its bytes in base64', () => {
    expect(issuedInvoicePdfSchema.safeParse({ fileName: 'faktura-0000000034.pdf', contentBase64: 'JVBERi0xLjQK' }).success).toBe(true);
    expect(issuedInvoicePdfSchema.safeParse({ fileName: 'faktura-34.pdf', contentBase64: 'JVBERi0xLjQK' }).success).toBe(false);
    expect(issuedInvoicePdfSchema.safeParse({ fileName: 'faktura-0000000034.pdf', contentBase64: 'не е base64' }).success).toBe(false);
  });
});

describe('the routes of the issued invoices are in the registry', () => {
  test('the seven routes, the preview before the route of one invoice', () => {
    const own = routes.filter((r) => r.path.startsWith('/companies/{companyId}/issued-invoices')).map((r) => `${r.method} ${r.path}`);
    expect(own).toEqual([
      'GET /companies/{companyId}/issued-invoices',
      'POST /companies/{companyId}/issued-invoices',
      'POST /companies/{companyId}/issued-invoices/preview',
      'GET /companies/{companyId}/issued-invoices/{invoiceId}',
      'PATCH /companies/{companyId}/issued-invoices/{invoiceId}',
      'POST /companies/{companyId}/issued-invoices/{invoiceId}/issue',
      'GET /companies/{companyId}/issued-invoices/{invoiceId}/pdf',
    ]);
  });

  test('К12: the creation and the issuing ask for Idempotency-Key; the preview does not', () => {
    const byName = new Map(routes.map((r) => [r.name, r]));
    expect(byName.get('createIssuedInvoice')?.idempotencyKey).toBe(true);
    expect(byName.get('issueInvoice')?.idempotencyKey).toBe(true);
    expect(byName.get('previewIssuedInvoice')?.idempotencyKey).toBe(false);
  });
});
