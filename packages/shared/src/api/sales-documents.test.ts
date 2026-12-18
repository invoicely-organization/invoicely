// The contract of the sales documents: the register (its query, its rows), the payment, „Анулирай номера“, and a
// document from its draft to „Издай“. The texts are copied by hand, so a change of a text in the code fails here.
import { describe, expect, test } from 'vitest';
import { ERROR_CODES, ERROR_STATUS, fieldErrorsOf } from './errors.ts';
import { routes } from './routes.ts';
import {
  alreadyIssuedMessage,
  counterpartyDataMissingMessage,
  createSalesDocumentSchema,
  createSalesNoteSchema,
  issuerDataMissingMessage,
  lateInvoiceMessage,
  notReadyToIssueDetailsSchema,
  salesDocumentPaymentSchema,
  salesDocumentPdfSchema,
  salesDocumentUblSchema,
  salesDocumentSchema,
  salesDocumentsQuerySchema,
  salesRegisterRowSchema,
  salesRegisterSchema,
  updateSalesDocumentSchema,
  voidNumberSchema,
  voidSalesDocumentSchema,
} from './sales-documents.ts';
import { voidingProtocolPdfSchema } from './sales-document-sheet.ts';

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
    counterpartyType: null,
    issuer: { name: 'Фючър Екс ЕООД', eik: '206123451', vatNumber: 'BG206123451', address: 'ул. Шипка 12, 1000 София', country: 'BG', iban: null, bankName: null },
    issueDate: '2026-12-16',
    taxEventDate: '2026-12-16',
    dueDate: null,
    paidOn: null,
    voidReason: 'Анулиран номер, запълва пропуск',
    voidedOn: '2026-12-17',
    voidedBy: { id: ID, name: 'Йоан Димитров' },
    fillsGap: true,
    reason: null,
    corrects: null,
    basedOn: null,
    replaces: null,
    related: [],
    balance: null,
    treatmentDate: '2026-12-16',
    replaceable: false,
    currency: 'EUR',
    paymentMethod: 'bank_transfer',
    orderReference: null,
    bankAccountId: null,
    note: null,
    freeLegalBasis: null,
    lines: [],
    totals: { netCents: 0, vatCents: 0, grossCents: 0 },
    euro: null,
    rateBasis: 'tax_event_date',
    invoiceRate: null,
    vatBreakdown: [],
    warnings: [],
    vatChanges: [],
    problems: [],
    vatPeriod: null,
    issuedAt: null,
    issuedBy: null,
    version: 1,
  };

  test('a void number: no counterparty, no lines, with its reason, the day and who made it void', () => {
    expect(salesDocumentSchema.safeParse(DOCUMENT).success).toBe(true);
  });

  test('a draft says what remains before „Издай“, each with its field; the kind of its counterparty; how it is paid and the order of the client', () => {
    const line = { productId: null, description: '', unitCode: 'H87', quantity: '1', unitPrice: null, vatTreatmentId: ID, saveAsProduct: true, vatRateBp: 2000, netCents: 0 };
    const draft = {
      ...DOCUMENT,
      status: 'draft',
      state: 'draft',
      voidReason: null,
      counterpartyType: 'eu_company',
      paymentMethod: 'card',
      orderReference: 'PO-4471',
      lines: [line],
      problems: [{ field: 'line-0', text: 'Ред 1: липсва цена.' }],
    };
    expect(salesDocumentSchema.safeParse(draft).success).toBe(true);
    expect(salesDocumentSchema.safeParse({ ...draft, problems: undefined }).success).toBe(false);
    expect(salesDocumentSchema.safeParse({ ...draft, paymentMethod: 'cheque' }).success).toBe(false);
    expect(salesDocumentSchema.safeParse({ ...draft, lines: [{ ...line, saveAsProduct: undefined }] }).success).toBe(false);
  });

  test('the answer of a change names the written lines whose VAT moved with the counterparty: the place, from what and to what', () => {
    const moved = { line: 1, from: { vatTreatmentId: ID, title: 'Освободена: наем на жилище на физическо лице' }, to: { vatTreatmentId: ID, title: '20%' } };
    expect(salesDocumentSchema.safeParse({ ...DOCUMENT, vatChanges: [moved] }).success).toBe(true);
    expect(salesDocumentSchema.safeParse({ ...DOCUMENT, vatChanges: [{ ...moved, to: undefined }] }).success).toBe(false);
    expect(salesDocumentSchema.safeParse({ ...DOCUMENT, vatChanges: undefined }).success).toBe(false);
  });

  test('a document in dollars carries its sums in euro with the rate of the ECB and the day the rate is of', () => {
    const euro = { rate: '1.096800', rateDate: '2026-11-18', netCents: 255_288, vatCents: 0, grossCents: 255_288 };
    const inDollars = { ...DOCUMENT, status: 'issued', state: 'unpaid', voidReason: null, currency: 'USD', totals: { netCents: 280_000, vatCents: 0, grossCents: 280_000 }, euro };
    expect(salesDocumentSchema.safeParse(inDollars).success).toBe(true);
    // A draft whose tax event has no rate yet has no sums in euro.
    expect(salesDocumentSchema.safeParse({ ...inDollars, status: 'draft', state: 'draft', euro: null }).success).toBe(true);
    expect(salesDocumentSchema.safeParse({ ...inDollars, euro: undefined }).success).toBe(false);
    // The rate is a text with six decimals, never a number; its day is a date.
    expect(salesDocumentSchema.safeParse({ ...inDollars, euro: { ...euro, rate: 1.0968 } }).success).toBe(false);
    expect(salesDocumentSchema.safeParse({ ...inDollars, euro: { ...euro, rate: '1.0968' } }).success).toBe(false);
    expect(salesDocumentSchema.safeParse({ ...inDollars, euro: { ...euro, rateDate: '18.11.2026' } }).success).toBe(false);
  });

  test('a note to an invoice in dollars says which rate it takes, and carries the rate of its invoice with its day', () => {
    const note = { ...DOCUMENT, kind: 'credit_note', currency: 'USD', rateBasis: 'invoice', invoiceRate: { rate: '1.096800', rateDate: '2026-11-18' } };
    expect(salesDocumentSchema.safeParse(note).success).toBe(true);
    expect(salesDocumentSchema.safeParse({ ...note, rateBasis: 'tax_event_date' }).success).toBe(true);
    expect(salesDocumentSchema.safeParse({ ...note, rateBasis: 'note_date' }).success).toBe(false);
    expect(salesDocumentSchema.safeParse({ ...note, rateBasis: undefined }).success).toBe(false);
    expect(salesDocumentSchema.safeParse({ ...note, invoiceRate: { rate: '1.0968', rateDate: '2026-11-18' } }).success).toBe(false);
  });

  test('the currency of a document is one of the supported ones: no lev', () => {
    expect(salesDocumentSchema.safeParse({ ...DOCUMENT, currency: 'BGN' }).success).toBe(false);
    expect(salesDocumentSchema.safeParse({ ...DOCUMENT, currency: 'usd' }).success).toBe(false);
  });

  test('a paid one carries the day it was paid', () => {
    expect(salesDocumentSchema.safeParse({ ...DOCUMENT, status: 'issued', state: 'paid', paidOn: '2026-12-16', voidReason: null }).success).toBe(true);
    expect(salesDocumentSchema.safeParse({ ...DOCUMENT, paidOn: '16.12.2026' }).success).toBe(false);
  });
});

describe('what a document is tied to', () => {
  const DOCUMENT = {
    id: ID,
    kind: 'credit_note',
    status: 'issued',
    state: 'unpaid',
    number: '0000000111',
    startsSequence: false,
    counterpartyId: null,
    counterparty: null,
    counterpartyType: null,
    issuer: { name: 'Фючър Екс ЕООД', eik: '206123451', vatNumber: 'BG206123451', address: null, country: 'BG', iban: null, bankName: null },
    issueDate: '2026-12-10',
    taxEventDate: '2026-12-10',
    dueDate: null,
    paidOn: null,
    voidReason: null,
    voidedOn: null,
    voidedBy: null,
    fillsGap: false,
    reason: 'Отстъпка за прекъсване на услугата',
    corrects: { id: ID, kind: 'invoice', number: '0000000101', issueDate: '2026-11-03', state: 'paid' },
    basedOn: null,
    replaces: null,
    related: [],
    balance: null,
    treatmentDate: '2026-12-10',
    replaceable: false,
    currency: 'EUR',
    paymentMethod: 'bank_transfer',
    orderReference: null,
    bankAccountId: null,
    note: null,
    freeLegalBasis: null,
    lines: [],
    totals: { netCents: 5000, vatCents: 1000, grossCents: 6000 },
    euro: null,
    rateBasis: 'tax_event_date',
    invoiceRate: null,
    vatBreakdown: [],
    warnings: [],
    vatChanges: [],
    problems: [],
    vatPeriod: '2026-12',
    issuedAt: null,
    issuedBy: null,
    version: 2,
  };

  test('a note says its reason and the invoice it is to, with its number and its date', () => {
    expect(salesDocumentSchema.safeParse(DOCUMENT).success).toBe(true);
    expect(salesDocumentSchema.safeParse({ ...DOCUMENT, corrects: { id: ID, kind: 'invoice', number: '101', issueDate: '2026-11-03', state: 'paid' } }).success).toBe(false);
    expect(salesDocumentSchema.safeParse({ ...DOCUMENT, corrects: undefined }).success).toBe(false);
  });

  test('an invoice lists its notes, a proforma the invoice by it, a void document the one in its place, each with how it is tied', () => {
    const note = { id: ID, kind: 'credit_note', number: '0000000111', issueDate: '2026-12-10', state: 'unpaid' };
    for (const relation of ['corrects', 'basedOn', 'replaces']) {
      expect(salesDocumentSchema.safeParse({ ...DOCUMENT, related: [{ ...note, relation }] }).success, relation).toBe(true);
    }
    expect(salesDocumentSchema.safeParse({ ...DOCUMENT, related: [note] }).success).toBe(false);
  });
});

describe('„Анулирай“, „КИ“ and „ДИ“', () => {
  test('„Анулирай“ asks for a reason: not none, not spaces, up to 500 characters', () => {
    expect(voidSalesDocumentSchema.parse({ reason: ' Грешен контрагент ' })).toEqual({ reason: 'Грешен контрагент' });
    expect(voidSalesDocumentSchema.safeParse({}).success).toBe(false);
    expect(voidSalesDocumentSchema.safeParse({ reason: '   ' }).success).toBe(false);
    expect(voidSalesDocumentSchema.safeParse({ reason: 'а'.repeat(501) }).success).toBe(false);
    const refused = voidSalesDocumentSchema.safeParse({ reason: '' });
    expect(refused.success ? [] : refused.error.issues.map((issue) => issue.message)).toEqual(['Напиши причината за анулирането']);
  });

  test('a note to an invoice is a credit note or a debit note', () => {
    expect(createSalesNoteSchema.safeParse({ kind: 'credit_note' }).success).toBe(true);
    expect(createSalesNoteSchema.safeParse({ kind: 'debit_note' }).success).toBe(true);
    expect(createSalesNoteSchema.safeParse({ kind: 'invoice' }).success).toBe(false);
    expect(createSalesNoteSchema.safeParse({}).success).toBe(false);
  });
});

const COUNTERPARTY = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c52';
const TREATMENT = '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c53';
const LINE = { productId: null, description: 'Консултантски услуги', unitCode: 'HUR', quantity: '10', unitPrice: '100', vatTreatmentId: TREATMENT };
const DRAFT = {
  counterpartyId: COUNTERPARTY,
  issueDate: '2026-11-30',
  taxEventDate: '2026-11-30',
  dueDate: '2026-12-14',
  currency: 'EUR',
  paymentMethod: 'bank_transfer',
  orderReference: null,
  bankAccountId: null,
  note: null,
  freeLegalBasis: null,
  lines: [LINE],
  version: 3,
};

function messagesOf(input: unknown): Record<string, string> {
  const parsed = updateSalesDocumentSchema.safeParse(input);
  if (parsed.success) return {};
  return Object.fromEntries(fieldErrorsOf(updateSalesDocumentSchema, parsed.error.issues, input).map((f) => [f.path, f.message]));
}

describe('a new draft', () => {
  test('says only its kind: an invoice or a proforma; a note is made from its invoice', () => {
    expect(createSalesDocumentSchema.safeParse({ kind: 'invoice' }).success).toBe(true);
    expect(createSalesDocumentSchema.safeParse({ kind: 'proforma' }).success).toBe(true);
    expect(createSalesDocumentSchema.safeParse({ kind: 'credit_note' }).success).toBe(false);
    expect(createSalesDocumentSchema.safeParse({}).success).toBe(false);
    expect(createSalesDocumentSchema.safeParse({ kind: 'invoice', issueDate: '2026-11-30' }).success).toBe(false);
  });
});

describe('a draft is saved as it is', () => {
  test('a draft with a counterparty and lines passes, with the version the client read', () => {
    expect(updateSalesDocumentSchema.safeParse(DRAFT).success).toBe(true);
    expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, version: undefined }).success).toBe(false);
  });

  test('without a counterparty, without lines, with a line without a description, with a quantity of 0 and without a price', () => {
    expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, counterpartyId: null, lines: [] }).success).toBe(true);
    expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, lines: [{ ...LINE, quantity: '0', description: '', unitPrice: null }] }).success).toBe(true);
  });

  test('with dates out of order: what stops „Издай“ is said in the answer, not refused at the save', () => {
    expect(messagesOf({ ...DRAFT, taxEventDate: '2026-12-01', dueDate: '2026-11-29' })).toEqual({});
  });

  test('a line is kept as a product at „Издай“ unless it says no', () => {
    expect(updateSalesDocumentSchema.parse(DRAFT).lines[0]?.saveAsProduct).toBe(true);
    expect(updateSalesDocumentSchema.parse({ ...DRAFT, lines: [{ ...LINE, saveAsProduct: false }] }).lines[0]?.saveAsProduct).toBe(false);
  });

  test('the rate of a note is the one of its invoice or the one for its own date; left out, the draft keeps the one it has', () => {
    expect(updateSalesDocumentSchema.parse({ ...DRAFT, rateBasis: 'invoice' }).rateBasis).toBe('invoice');
    expect(updateSalesDocumentSchema.parse({ ...DRAFT, rateBasis: 'tax_event_date' }).rateBasis).toBe('tax_event_date');
    expect(updateSalesDocumentSchema.parse(DRAFT).rateBasis).toBeUndefined();
    expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, rateBasis: 'note_date' }).success).toBe(false);
  });

  test('the currency is the euro or one the ECB publishes a rate for; the lev is not among them', () => {
    for (const currency of ['EUR', 'USD', 'GBP', 'CHF']) expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, currency }).success).toBe(true);
    expect(messagesOf({ ...DRAFT, currency: 'BGN' })).toEqual({ currency: 'Избери валута от списъка' });
    expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, currency: undefined }).success).toBe(false);
  });

  test('it is paid by bank, in cash or with a card', () => {
    for (const paymentMethod of ['bank_transfer', 'cash', 'card']) expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, paymentMethod }).success).toBe(true);
    expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, paymentMethod: 'cheque' }).success).toBe(false);
    expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, paymentMethod: undefined }).success).toBe(false);
  });

  test('the number of the order of the client is up to 100 characters', () => {
    expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, orderReference: 'PO-4471' }).success).toBe(true);
    expect(messagesOf({ ...DRAFT, orderReference: '1'.repeat(101) })).toEqual({ orderReference: 'Номерът на поръчката е до 100 знака' });
  });

  test('the reason of a note is up to 500 characters; a draft that sends none has none', () => {
    expect(updateSalesDocumentSchema.parse(DRAFT).reason).toBeNull();
    expect(updateSalesDocumentSchema.parse({ ...DRAFT, reason: 'Върната стока' }).reason).toBe('Върната стока');
    expect(messagesOf({ ...DRAFT, reason: 'а'.repeat(501) })).toEqual({ reason: 'Основанието е до 500 знака' });
  });

  test('a quantity or a price as a number, with a comma, with 5 decimals or under 0 is refused', () => {
    expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, lines: [{ ...LINE, quantity: 10 }] }).success).toBe(false);
    expect(messagesOf({ ...DRAFT, lines: [{ ...LINE, quantity: '1,5' }] })).toEqual({ 'lines.0.quantity': 'Въведи количество с до 4 знака след запетаята' });
    expect(messagesOf({ ...DRAFT, lines: [{ ...LINE, unitPrice: '0.12345' }] })).toEqual({ 'lines.0.unitPrice': 'Въведи цена с до 4 знака след запетаята' });
    expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, lines: [{ ...LINE, unitPrice: '-1' }] }).success).toBe(false);
  });

  test('a note is up to 500 characters and a document up to 200 lines', () => {
    expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, note: 'а'.repeat(500) }).success).toBe(true);
    expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, note: 'а'.repeat(501) }).success).toBe(false);
    expect(updateSalesDocumentSchema.safeParse({ ...DRAFT, lines: Array.from({ length: 201 }, () => LINE) }).success).toBe(false);
  });
});

describe('the texts of the errors and the warning', () => {
  test('„Документът вече е издаден с № 0000000152“', () => {
    expect(alreadyIssuedMessage('0000000152')).toBe('Документът вече е издаден с № 0000000152');
  });

  test('the late invoice', () => {
    expect(lateInvoiceMessage(10)).toBe('Фактурата се издава 10 дни след данъчното събитие; срокът е 5 дни (чл. 113, ал. 4 ЗДДС)');
  });

  test('the missing data of the counterparty and of the company', () => {
    expect(counterpartyDataMissingMessage(['street', 'city'])).toBe('На контрагента липсват данни за документа: улица, град');
    expect(issuerDataMissingMessage(['city', 'postalCode'])).toBe('На фирмата липсват данни за документа: град, пощенски код');
  });
});

describe('„Издай“ of a draft with something remaining', () => {
  test('is NOT_READY_TO_ISSUE with what remains; the refusals of „Издай“ that became what remains are no codes any more', () => {
    expect(notReadyToIssueDetailsSchema.safeParse({ problems: [{ field: 'counterparty', text: 'Избери контрагент.' }] }).success).toBe(true);
    expect(notReadyToIssueDetailsSchema.safeParse({ problems: [] }).success).toBe(false);
    expect(ERROR_CODES).toContain('NOT_READY_TO_ISSUE');
    const gone: readonly string[] = ['INVOICE_DATE_OUT_OF_ORDER', 'COUNTERPARTY_DATA_MISSING', 'ISSUER_DATA_MISSING'];
    expect(ERROR_CODES.filter((code) => gone.includes(code))).toEqual([]);
  });
});

describe('the answer for the PDF', () => {
  test('the file of the invoice by its number, its bytes in base64', () => {
    expect(salesDocumentPdfSchema.safeParse({ fileName: 'faktura-0000000034.pdf', contentBase64: 'JVBERi0xLjQK' }).success).toBe(true);
    expect(salesDocumentPdfSchema.safeParse({ fileName: 'faktura-34.pdf', contentBase64: 'JVBERi0xLjQK' }).success).toBe(false);
    expect(salesDocumentPdfSchema.safeParse({ fileName: 'faktura-0000000034.pdf', contentBase64: 'не е base64' }).success).toBe(false);
  });

  test('the file of a note and of a proforma is named by its kind', () => {
    for (const fileName of ['kreditno-izvestie-0000000111.pdf', 'debitno-izvestie-0000000112.pdf', 'proforma-0000000020.pdf']) {
      expect(salesDocumentPdfSchema.safeParse({ fileName, contentBase64: 'JVBERi0xLjQK' }).success, fileName).toBe(true);
    }
    expect(salesDocumentPdfSchema.safeParse({ fileName: 'dokument-0000000111.pdf', contentBase64: 'JVBERi0xLjQK' }).success).toBe(false);
  });

  test('the protocol of a voiding is named by the number of the void document', () => {
    expect(voidingProtocolPdfSchema.safeParse({ fileName: 'protokol-za-anulirane-0000000106.pdf', contentBase64: 'JVBERi0xLjQK' }).success).toBe(true);
    expect(voidingProtocolPdfSchema.safeParse({ fileName: 'faktura-0000000106.pdf', contentBase64: 'JVBERi0xLjQK' }).success).toBe(false);
  });
});

describe('the answer for the UBL file', () => {
  test('the file by the number of the document, its bytes in base64', () => {
    expect(salesDocumentUblSchema.safeParse({ fileName: 'ubl-0000000034.xml', contentBase64: 'PD94bWw=' }).success).toBe(true);
    expect(salesDocumentUblSchema.safeParse({ fileName: 'ubl-34.xml', contentBase64: 'PD94bWw=' }).success).toBe(false);
    expect(salesDocumentUblSchema.safeParse({ fileName: 'ubl-0000000034.xml', contentBase64: '<Invoice>' }).success).toBe(false);
  });

  test('the route refuses a draft, a void document and a document with no UBL file', () => {
    const route = routes.find((r) => r.name === 'getSalesDocumentUbl');
    expect(route?.errors).toEqual(expect.arrayContaining(['NOT_FOUND', 'NOT_ISSUED', 'DOCUMENT_VOID', 'NO_UBL']));
    expect(ERROR_STATUS.NO_UBL).toBe(422);
  });
});

describe('the routes of the sales documents are in the registry', () => {
  test('the register, a new draft, the void number, then one document: read, changed, deleted, issued, paid and its PDF', () => {
    const paths = routes.filter((r) => r.path.includes('/sales-documents')).map((r) => `${r.method} ${r.path}`);
    expect(paths).toEqual([
      'GET /companies/{companyId}/sales-documents',
      'POST /companies/{companyId}/sales-documents',
      'POST /companies/{companyId}/sales-documents/void-number',
      'GET /companies/{companyId}/sales-documents/{documentId}',
      'PATCH /companies/{companyId}/sales-documents/{documentId}',
      'DELETE /companies/{companyId}/sales-documents/{documentId}',
      'POST /companies/{companyId}/sales-documents/{documentId}/issue',
      'PUT /companies/{companyId}/sales-documents/{documentId}/payment',
      'GET /companies/{companyId}/sales-documents/{documentId}/pdf',
      'GET /companies/{companyId}/sales-documents/{documentId}/sheet',
      'GET /companies/{companyId}/sales-documents/{documentId}/voiding-protocol',
      'GET /companies/{companyId}/sales-documents/{documentId}/ubl',
      'POST /companies/{companyId}/sales-documents/{documentId}/void',
      'POST /companies/{companyId}/sales-documents/{documentId}/notes',
      'POST /companies/{companyId}/sales-documents/{documentId}/invoice',
      'POST /companies/{companyId}/sales-documents/{documentId}/replacement',
    ]);
  });

  test('no route and no name of „issued-invoices“ is left', () => {
    expect(routes.filter((r) => r.path.includes('issued-invoices') || /issuedinvoice/i.test(r.name)).map((r) => r.name)).toEqual([]);
  });

  test('a new draft, the void number and „Издай“ ask for Idempotency-Key; a change goes by its version and a payment said twice is the same payment', () => {
    const keyed = routes.filter((r) => r.path.includes('/sales-documents') && r.idempotencyKey).map((r) => r.name);
    expect(keyed).toEqual(['createSalesDocument', 'voidSalesNumber', 'issueSalesDocument', 'voidSalesDocument', 'createSalesNote', 'createInvoiceByProforma', 'createReplacementDocument']);
  });

  test('a VAT number of the EU is looked up in VIES outside any company, as an ЕИК is', () => {
    expect(routes.some((r) => r.method === 'GET' && r.path === '/registry/vat/{vatNumber}')).toBe(true);
  });
});

describe('the refusals of „Анулирай“ and of the drafts made from another document', () => {
  test('each has its code: an invoice with an issued note, a note not to an invoice, an invoice not by a proforma, a new document not in the place of a void one or in the place of one that fills a gap', () => {
    for (const code of ['HAS_ISSUED_NOTE', 'NOT_AN_INVOICE', 'NOT_A_PROFORMA', 'NOT_VOID', 'FILLS_GAP']) expect(ERROR_CODES, code).toContain(code);
    const errorsOf = (name: string) => routes.find((r) => r.name === name)?.errors ?? [];
    expect(errorsOf('voidSalesDocument')).toEqual(expect.arrayContaining(['NOT_FOUND', 'NOT_ISSUED', 'DOCUMENT_VOID', 'HAS_ISSUED_NOTE']));
    expect(errorsOf('createSalesNote')).toEqual(expect.arrayContaining(['NOT_FOUND', 'NOT_ISSUED', 'DOCUMENT_VOID', 'NOT_AN_INVOICE']));
    expect(errorsOf('createInvoiceByProforma')).toEqual(expect.arrayContaining(['NOT_FOUND', 'NOT_ISSUED', 'DOCUMENT_VOID', 'NOT_A_PROFORMA']));
    expect(errorsOf('createReplacementDocument')).toEqual(expect.arrayContaining(['NOT_FOUND', 'NOT_VOID', 'FILLS_GAP', 'ALREADY_REPLACED']));
    expect(ERROR_STATUS.ALREADY_REPLACED).toBe(422);
  });

  test('a credit note to an invoice credited in full, and an invoice by a proforma invoiced in full or with a draft by it, are refused with their codes', () => {
    const errorsOf = (name: string) => routes.find((r) => r.name === name)?.errors ?? [];
    expect(errorsOf('createSalesNote')).toContain('FULLY_CREDITED');
    expect(errorsOf('createInvoiceByProforma')).toEqual(expect.arrayContaining(['FULLY_INVOICED', 'HAS_DRAFT']));
    for (const code of ['FULLY_CREDITED', 'FULLY_INVOICED', 'HAS_DRAFT'] as const) expect(ERROR_STATUS[code]).toBe(422);
  });
});
