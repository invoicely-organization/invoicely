// The contract of the register of the sales documents: its query, its rows, the payment and „Анулирай номера“.
import { describe, expect, test } from 'vitest';
import { issuedInvoiceSchema } from './issued-invoices.ts';
import { routes } from './routes.ts';
import {
  salesDocumentPaymentSchema,
  salesDocumentsQuerySchema,
  salesRegisterRowSchema,
  salesRegisterSchema,
  voidNumberSchema,
} from './sales-documents.ts';

const ID = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c51';
const ROW = {
  type: 'document',
  id: ID,
  kind: 'invoice',
  number: '0000000107',
  issueDate: '2026-12-01',
  counterpartyName: 'Алфа Софт ООД',
  state: 'overdue',
  currency: 'EUR',
  grossCents: 118_800,
};
const GAP = { type: 'gap', from: '0000000108', to: '0000000108' };

describe('the query of the register', () => {
  test('no filter, or one kind and one state together with a search', () => {
    expect(salesDocumentsQuerySchema.safeParse({}).success).toBe(true);
    expect(salesDocumentsQuerySchema.parse({ q: ' 108 ', kind: 'notes', state: 'unpaid' })).toEqual({ q: '108', kind: 'notes', state: 'unpaid' });
  });

  test('the kinds are „Фактури“, „Известия“ and „Проформи“; the states „Неплатени“, „Чернови“ and „Анулирани“', () => {
    for (const kind of ['invoice', 'notes', 'proforma']) expect(salesDocumentsQuerySchema.safeParse({ kind }).success).toBe(true);
    for (const state of ['unpaid', 'draft', 'voided']) expect(salesDocumentsQuerySchema.safeParse({ state }).success).toBe(true);
    expect(salesDocumentsQuerySchema.safeParse({ kind: 'credit_note' }).success).toBe(false);
    expect(salesDocumentsQuerySchema.safeParse({ state: 'paid' }).success).toBe(false);
    expect(salesDocumentsQuerySchema.safeParse({ state: ['unpaid', 'draft'] }).success).toBe(false);
  });
});

describe('a row of the register', () => {
  test('a document with its state and its sum, and a gap with its numbers', () => {
    expect(salesRegisterRowSchema.safeParse(ROW).success).toBe(true);
    expect(salesRegisterRowSchema.safeParse(GAP).success).toBe(true);
  });

  test('a draft has no counterparty yet, and the sum of a credit note is with a minus', () => {
    expect(salesRegisterRowSchema.safeParse({ ...ROW, state: 'draft', counterpartyName: null }).success).toBe(true);
    expect(salesRegisterRowSchema.safeParse({ ...ROW, kind: 'credit_note', grossCents: -6_000 }).success).toBe(true);
  });

  test('the state is one of the five, and a number is ten digits', () => {
    expect(salesRegisterRowSchema.safeParse({ ...ROW, state: 'issued' }).success).toBe(false);
    expect(salesRegisterRowSchema.safeParse({ ...ROW, number: '107' }).success).toBe(false);
    expect(salesRegisterRowSchema.safeParse({ ...GAP, from: '108' }).success).toBe(false);
  });
});

describe('the answer of the register', () => {
  test('the rows, the months of the page with the sum of what was issued in euro, and how many documents the company has', () => {
    const register = { items: [GAP, ROW], nextCursor: null, months: [{ month: '2026-12', issuedEurCents: 501_000 }], documentCount: 11 };
    expect(salesRegisterSchema.safeParse(register).success).toBe(true);
    expect(salesRegisterSchema.safeParse({ ...register, months: [{ month: '12.2026', issuedEurCents: 0 }] }).success).toBe(false);
  });

  test('a month in which the credit notes are more than the invoices has a sum under 0', () => {
    expect(salesRegisterSchema.safeParse({ items: [], nextCursor: null, months: [{ month: '2026-12', issuedEurCents: -6_000 }], documentCount: 1 }).success).toBe(true);
  });
});

describe('the payment and the void number', () => {
  test('the payment says only paid or not: the day is today, of the api', () => {
    expect(salesDocumentPaymentSchema.safeParse({ paid: true }).success).toBe(true);
    expect(salesDocumentPaymentSchema.safeParse({ paid: true, paidOn: '2026-11-10' }).success).toBe(false);
    expect(salesDocumentPaymentSchema.safeParse({}).success).toBe(false);
  });

  test('„Анулирай номера“ takes a number of ten digits', () => {
    expect(voidNumberSchema.safeParse({ number: '0000000108' }).success).toBe(true);
    expect(voidNumberSchema.safeParse({ number: '108' }).success).toBe(false);
  });
});

describe('a document in an answer', () => {
  const DOCUMENT = {
    id: ID,
    kind: 'invoice',
    status: 'void',
    state: 'voided',
    number: '0000000108',
    startsSequence: false,
    counterpartyId: null,
    counterparty: null,
    issuer: { name: 'Фючър Екс ЕООД', eik: '206123451', vatNumber: 'BG206123451', address: 'ул. Шипка 12, 1000 София', country: 'BG', iban: null, bankName: null },
    issueDate: '2026-12-16',
    taxEventDate: '2026-12-16',
    dueDate: null,
    paidOn: null,
    voidReason: 'Анулиран номер, запълва пропуск',
    currency: 'EUR',
    bankAccountId: null,
    note: null,
    lines: [],
    totals: { netCents: 0, vatCents: 0, grossCents: 0 },
    vatBreakdown: [],
    warnings: [],
    vatPeriod: null,
    issuedAt: null,
    issuedBy: null,
    version: 1,
  };

  test('a void number: no counterparty, no lines, with its reason', () => {
    expect(issuedInvoiceSchema.safeParse(DOCUMENT).success).toBe(true);
  });

  test('a paid one carries the day it was paid', () => {
    expect(issuedInvoiceSchema.safeParse({ ...DOCUMENT, status: 'issued', state: 'paid', paidOn: '2026-12-16', voidReason: null }).success).toBe(true);
    expect(issuedInvoiceSchema.safeParse({ ...DOCUMENT, paidOn: '16.12.2026' }).success).toBe(false);
  });
});

describe('the routes of the sales documents are in the registry', () => {
  const has = (method: string, path: string) => routes.some((r) => r.method === method && r.path === path);

  test('the register, one document, the payment and the void number; the void number before the route of one document', () => {
    const paths = routes.filter((r) => r.path.includes('/sales-documents')).map((r) => `${r.method} ${r.path}`);
    expect(paths).toEqual([
      'GET /companies/{companyId}/sales-documents',
      'POST /companies/{companyId}/sales-documents/void-number',
      'GET /companies/{companyId}/sales-documents/{documentId}',
      'PUT /companies/{companyId}/sales-documents/{documentId}/payment',
    ]);
  });

  test('they take the place of the list and the reading of „issued-invoices“', () => {
    expect(has('GET', '/companies/{companyId}/issued-invoices')).toBe(false);
    expect(has('GET', '/companies/{companyId}/issued-invoices/{invoiceId}')).toBe(false);
  });

  test('only the void number asks for Idempotency-Key: a payment said twice is the same payment', () => {
    const keyed = routes.filter((r) => r.path.includes('/sales-documents') && r.idempotencyKey).map((r) => r.name);
    expect(keyed).toEqual(['voidSalesNumber']);
  });
});
