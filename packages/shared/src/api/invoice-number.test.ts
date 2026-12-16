// The number of a document in the contract (ADR-0001): a draft has it from the start, the two sequences, and nothing
// of the start number and of „Номерация“ is left. Which number a draft may take is the rule of packages/domain
// (numbering); here are only the shapes.
import { describe, expect, test } from 'vitest';
import { DOCUMENT_KINDS, SEQUENCE_KINDS } from '../enums.ts';
import { ERROR_CODES } from './errors.ts';
import {
  invoiceWarningSchema,
  issueInvoice,
  issuedInvoiceListItemSchema,
  issuedInvoiceSchema,
  saveIssuedInvoiceSchema,
  updateIssuedInvoiceSchema,
} from './issued-invoices.ts';
import { routes } from './routes.ts';

const INVOICE = {
  counterpartyId: null,
  issueDate: '2026-11-30',
  taxEventDate: '2026-11-30',
  dueDate: null,
  currency: 'EUR',
  bankAccountId: null,
  note: null,
  lines: [],
};

const ID = '0193d4f1-2b3c-7d4e-8f5a-6b7c8d9e0f1a';

// A draft with no counterparty and no lines, as the api answers it.
const DRAFT = {
  ...INVOICE,
  id: ID,
  status: 'draft',
  number: '0000000001',
  startsSequence: true,
  counterparty: null,
  issuer: { name: 'Фючър Екс ЕООД', eik: null, vatNumber: null, address: null, country: null, iban: null, bankName: null },
  totals: { netCents: 0, vatCents: 0, grossCents: 0 },
  vatBreakdown: [],
  warnings: [],
  vatPeriod: null,
  issuedAt: null,
  issuedBy: null,
  version: 1,
};

describe('the number in the body of a draft', () => {
  test('a new draft sends none and takes the next one; a saved one sends the number written in it', () => {
    expect(saveIssuedInvoiceSchema.parse(INVOICE).number).toBeNull();
    expect(saveIssuedInvoiceSchema.parse({ ...INVOICE, number: null }).number).toBeNull();
    expect(updateIssuedInvoiceSchema.parse({ ...INVOICE, number: '0000004311', version: 1 }).number).toBe('0000004311');
  });

  test('a text that is not ten digits passes the schema: the rule of the number refuses it with its own text', () => {
    expect(saveIssuedInvoiceSchema.safeParse({ ...INVOICE, number: '4311' }).success).toBe(true);
  });

  test('a number that is not text is refused', () => {
    expect(saveIssuedInvoiceSchema.safeParse({ ...INVOICE, number: 4311 }).success).toBe(false);
  });

  test('the draft no longer carries a requested number', () => {
    expect(saveIssuedInvoiceSchema.parse({ ...INVOICE, requestedNumber: '32' })).not.toHaveProperty('requestedNumber');
  });
});

describe('the number in an answer', () => {
  test('a draft has its ten digits and says whether it starts its sequence', () => {
    expect(issuedInvoiceSchema.parse(DRAFT)).toMatchObject({ number: '0000000001', startsSequence: true });
  });

  test('a draft without a number, or with one that is not ten digits, is not an answer', () => {
    expect(issuedInvoiceSchema.safeParse({ ...DRAFT, number: null }).success).toBe(false);
    expect(issuedInvoiceSchema.safeParse({ ...DRAFT, number: '1' }).success).toBe(false);
    expect(issuedInvoiceSchema.safeParse({ ...DRAFT, startsSequence: undefined }).success).toBe(false);
  });

  test('a row of the list has its number, a draft too', () => {
    const row = { id: ID, status: 'draft', number: '0000000031', issueDate: '2026-11-30', counterpartyName: null, counterpartyVatNumber: null, netCents: 0, vatCents: 0, grossCents: 0 };
    expect(issuedInvoiceListItemSchema.safeParse(row).success).toBe(true);
    expect(issuedInvoiceListItemSchema.safeParse({ ...row, number: null }).success).toBe(false);
  });

  test('a number that fills a gap comes with a warning', () => {
    const warning = { code: 'NUMBER_FILLS_GAP', message: 'Номер 0000000024 е пропуснат. Фактурата ще го запълни.' };
    expect(invoiceWarningSchema.parse(warning)).toEqual(warning);
  });
});

describe('two sequences and no start number', () => {
  test('the sequences are the invoices with the notes, and the proformas', () => {
    expect(SEQUENCE_KINDS).toEqual(['invoice', 'proforma']);
  });

  test('a proforma is a kind of document', () => {
    expect(DOCUMENT_KINDS).toContain('proforma');
  });

  test('no route of the sequences is left in the registry', () => {
    expect(routes.filter((route) => route.path.includes('/sequences')).map((route) => `${route.method} ${route.path}`)).toEqual([]);
  });

  test('no error of the start number and of a number only forward is left', () => {
    const gone = ['START_NUMBER_ALREADY_SET', 'START_NUMBER_TOO_LOW', 'START_NUMBER_REQUIRED', 'NUMBER_NOT_AFTER_LAST'];
    expect(ERROR_CODES.filter((code) => gone.includes(code))).toEqual([]);
    expect(issueInvoice.errors.filter((code) => gone.includes(code))).toEqual([]);
  });
});
