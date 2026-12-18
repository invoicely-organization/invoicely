// The number of a document in the contract (ADR-0001): a draft has it from the start, the two sequences, and nothing
// of the start number and of „Номерация“ is left. Which number a draft may take is the rule of packages/domain
// (numbering); here are only the shapes.
import { describe, expect, test } from 'vitest';
import { DOCUMENT_KINDS, SEQUENCE_KINDS } from '../enums.ts';
import { ERROR_CODES } from './errors.ts';
import { routes } from './routes.ts';
import { createSalesDocumentSchema, invoiceWarningSchema, issueSalesDocument, salesDocumentSchema, updateSalesDocumentSchema } from './sales-documents.ts';

const INVOICE = {
  counterpartyId: null,
  issueDate: '2026-11-30',
  taxEventDate: '2026-11-30',
  dueDate: null,
  currency: 'EUR',
  paymentMethod: 'bank_transfer',
  orderReference: null,
  bankAccountId: null,
  note: null,
  freeLegalBasis: null,
  lines: [],
};

const ID = '0193d4f1-2b3c-7d4e-8f5a-6b7c8d9e0f1a';

// A draft with no counterparty and no lines, as the api answers it.
const DRAFT = {
  ...INVOICE,
  id: ID,
  kind: 'invoice',
  status: 'draft',
  state: 'draft',
  paidOn: null,
  voidReason: null,
  voidedOn: null,
  voidedBy: null,
  fillsGap: false,
  reason: null,
  corrects: null,
  basedOn: null,
  replaces: null,
  related: [],
  balance: null,
  treatmentDate: '2026-11-30',
  replaceable: false,
  number: '0000000001',
  startsSequence: true,
  counterparty: null,
  counterpartyType: null,
  issuer: { name: 'Фючър Екс ЕООД', eik: null, vatNumber: null, address: null, country: null, iban: null, bankName: null },
  totals: { netCents: 0, vatCents: 0, grossCents: 0 },
  euro: null,
  rateBasis: 'tax_event_date',
  invoiceRate: null,
  vatBreakdown: [],
  warnings: [],
  vatChanges: [],
  problems: [{ field: 'counterparty', text: 'Избери контрагент.' }],
  vatPeriod: null,
  issuedAt: null,
  issuedBy: null,
  version: 1,
};

describe('the number in the body of a draft', () => {
  test('a new draft sends no number: it takes the next one of its sequence', () => {
    expect(createSalesDocumentSchema.safeParse({ kind: 'invoice' }).success).toBe(true);
    expect(createSalesDocumentSchema.safeParse({ kind: 'invoice', number: '0000004311' }).success).toBe(false);
  });

  test('a change without a number keeps it; one with a number sends the number written in the draft', () => {
    expect(updateSalesDocumentSchema.parse({ ...INVOICE, version: 1 }).number).toBeNull();
    expect(updateSalesDocumentSchema.parse({ ...INVOICE, number: null, version: 1 }).number).toBeNull();
    expect(updateSalesDocumentSchema.parse({ ...INVOICE, number: '0000004311', version: 1 }).number).toBe('0000004311');
  });

  test('a text that is not ten digits passes the schema: the rule of the number refuses it with its own text', () => {
    expect(updateSalesDocumentSchema.safeParse({ ...INVOICE, number: '4311', version: 1 }).success).toBe(true);
  });

  test('a number that fills a gap is taken only when the change says the person confirmed it; not said, it is not confirmed', () => {
    expect(updateSalesDocumentSchema.parse({ ...INVOICE, number: '0000000024', version: 1 }).fillGap).toBe(false);
    expect(updateSalesDocumentSchema.parse({ ...INVOICE, number: '0000000024', fillGap: true, version: 1 }).fillGap).toBe(true);
  });

  test('a number that is not text is refused', () => {
    expect(updateSalesDocumentSchema.safeParse({ ...INVOICE, number: 4311, version: 1 }).success).toBe(false);
  });

  test('the draft no longer carries a requested number', () => {
    expect(updateSalesDocumentSchema.parse({ ...INVOICE, requestedNumber: '32', version: 1 })).not.toHaveProperty('requestedNumber');
  });
});

describe('the number in an answer', () => {
  test('a draft has its ten digits and says whether it starts its sequence', () => {
    expect(salesDocumentSchema.parse(DRAFT)).toMatchObject({ number: '0000000001', startsSequence: true });
  });

  test('a draft without a number, or with one that is not ten digits, is not an answer', () => {
    expect(salesDocumentSchema.safeParse({ ...DRAFT, number: null }).success).toBe(false);
    expect(salesDocumentSchema.safeParse({ ...DRAFT, number: '1' }).success).toBe(false);
    expect(salesDocumentSchema.safeParse({ ...DRAFT, startsSequence: undefined }).success).toBe(false);
  });

  test('a number that fills a gap and is not confirmed yet comes with a warning', () => {
    const warning = { code: 'NUMBER_FILLS_GAP', message: 'Номер 0000000024 е пропуснат. Документът ще го запълни.' };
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
    expect(issueSalesDocument.errors.filter((code) => gone.includes(code))).toEqual([]);
  });
});
