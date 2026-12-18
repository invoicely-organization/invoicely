import {
  type DocumentSheet,
  type FieldError,
  EURO,
  DOCUMENT_VOID_MESSAGE,
  NOT_ISSUED_MESSAGE,
  NO_UBL_FOR_PROFORMA_MESSAGE,
  NOT_READY_TO_ISSUE_MESSAGE,
  SALES_DOCUMENT_NOT_FOUND_MESSAGE,
  SALES_DOCUMENT_VERSION_CONFLICT_MESSAGE,
  type SalesDocument,
  type SalesDocumentPdf,
  type SalesDocumentUbl,
  type SalesDocumentProblem,
  type SalesRegister,
  type UpdateSalesDocument,
  type VoidingProtocolPdf,
  alreadyIssuedMessage,
  bgDate,
  createSalesDocumentSchema,
  createSalesNoteSchema,
  fieldErrorsOf,
  issueSalesDocumentSchema,
  lateInvoiceMessage,
  salesDocumentParamsSchema,
  salesDocumentPaymentSchema,
  salesDocumentsQuerySchema,
  updateSalesDocumentSchema,
  voidNumberSchema,
  voidSalesDocumentSchema,
} from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import type { z } from 'zod';
import { errorAnswer, jsonBody, validationFailed, withoutKey } from './common';

// The mocks of the sales documents: the register, a draft from „Фактура“ or „Проформа“ through its changes to „Издай“
// or „Изтрий“, „Платена“, the PDF, „Анулирай“, the drafts made from a document and „Анулирай номера“. The documents are kept in memory per company; a company the mock has not
// seen has none. The register is the documents by date and number, the newest first, with the months and the sums of
// the issued ones. A new draft takes the largest number plus one; a number of another document and one that is not ten
// digits are refused. The two sides and the rate are made up: every line is at 20%, the counterparty is „Клиент Едно
// ООД“. The gaps, „Просрочена“, the VAT by the counterparty, the order of the dates and everything else that remains
// before „Издай“ are the api's (packages/domain: document, register, numbering): here a draft lacks only a
// counterparty, a line, a description and a price.
const RATE_BP = 2000;
const LATE_AFTER_DAYS = 5;
const DUE_DAYS = 14;
const PROFORMA_DUE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_NUMBER = '0000000001';
// The treatment a new line starts with: the 20% of vat-treatments.mocks.ts.
const STANDARD_RATE_ID = '0193d0a1-0001-7a00-8000-000000000001';
const ISSUED_BY = { id: '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c01', name: 'Мария Тестова' };
const COUNTERPARTY = { name: 'Клиент Едно ООД', eik: '999000113', vatNumber: 'BG999000113', address: 'ул. Тестова 5, 1000 София', country: 'BG' };
const ISSUER = { name: 'Фирма А ЕООД', eik: '203456783', vatNumber: 'BG203456783', address: 'ул. Примерна 1, 1000 София', country: 'BG', iban: 'BG21STSA93000012345678', bankName: 'Банка ДСК' };
// A PDF of one empty page stands for the file the api draws.
// The name of the file and the title of the sheet of each kind, as the api gives them.
const PDF_NAME_OF: Readonly<Record<string, string>> = { invoice: 'faktura', credit_note: 'kreditno-izvestie', debit_note: 'debitno-izvestie', proforma: 'proforma' };
const SHEET_TITLE_OF: Readonly<Record<string, string>> = { invoice: 'ФАКТУРА', credit_note: 'КРЕДИТНО ИЗВЕСТИЕ', debit_note: 'ДЕБИТНО ИЗВЕСТИЕ', proforma: 'ПРОФОРМА ФАКТУРА' };
const MOCK_PDF_BASE64 = btoa(
  [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >> endobj',
    'trailer << /Root 1 0 R >>',
    '%%EOF',
  ].join('\n'),
);

const today = (): string => new Date().toISOString().slice(0, 10);

const companies = new Map<string, Map<string, SalesDocument>>();

function documentsOf(companyId: string): Map<string, SalesDocument> {
  const found = companies.get(companyId);
  if (found !== undefined) return found;
  const created = new Map<string, SalesDocument>();
  companies.set(companyId, created);
  return created;
}

// "33.3333" as a whole number of ten-thousandths; the schema let only such a text through.
function tenThousandths(decimal: string): bigint {
  const [whole = '0', fraction = ''] = decimal.split('.');
  return BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4, '0'));
}

// A plausible value of a line in cents, the half up: whole numbers only, as every sum of the contract.
function netCentsOf(quantity: string, unitPrice: string | null): number {
  return Number((tenThousandths(quantity) * tenThousandths(unitPrice ?? '0') + 500_000n) / 1_000_000n);
}

const MOCK_RATE = '1.100000';
// A plausible sum in euro at the made-up rate, the half up.
function inEuro(cents: number): number {
  return Number((BigInt(cents) * 20n + 11n) / 22n);
}

type Fields = Omit<UpdateSalesDocument, 'version' | 'number' | 'fillGap'>;

function problemsOf(fields: Fields): SalesDocumentProblem[] {
  const problems: SalesDocumentProblem[] = [];
  if (fields.counterpartyId === null) problems.push({ field: 'counterparty', text: 'Избери контрагент.' });
  if (fields.lines.length === 0) problems.push({ field: 'lines', text: 'Добави поне един ред.' });
  fields.lines.forEach((line, index) => {
    if (line.description.trim() === '') problems.push({ field: `line-${index}`, text: `Ред ${index + 1}: какво се продава?` });
    if (line.unitPrice === null) problems.push({ field: `line-${index}`, text: `Ред ${index + 1}: липсва цена.` });
  });
  return problems;
}

// What a draft is and what it points to; a change keeps them, and the rate a note takes unless it sends another.
type Made = Pick<SalesDocument, 'kind' | 'corrects' | 'basedOn' | 'replaces'> & Partial<Pick<SalesDocument, 'rateBasis'>>;
const INVOICE: Made = { kind: 'invoice', corrects: null, basedOn: null, replaces: null };
const isNote = (kind: SalesDocument['kind']): boolean => kind === 'credit_note' || kind === 'debit_note';
const sameSequence = (a: SalesDocument['kind'], b: SalesDocument['kind']): boolean => (a === 'proforma') === (b === 'proforma');

function linkOf(document: SalesDocument): NonNullable<SalesDocument['corrects']> {
  return { id: document.id, kind: document.kind, number: document.number, issueDate: document.issueDate, state: document.state };
}

// The next number of the sequence of this kind: the largest plus one, the first one in an empty sequence.
function nextNumber(documents: Map<string, SalesDocument>, kind: SalesDocument['kind']): string {
  const numbers = [...documents.values()].filter((document) => sameSequence(document.kind, kind)).map((document) => Number(document.number));
  return numbers.length === 0 ? FIRST_NUMBER : String(Math.max(...numbers) + 1).padStart(10, '0');
}

const daysFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

// A document as it is read: with the documents that point to it now.
function withRelated(documents: Map<string, SalesDocument>, document: SalesDocument): SalesDocument {
  const related = [...documents.values()].flatMap((other) =>
    (['corrects', 'basedOn', 'replaces'] as const).flatMap((relation) => (other[relation]?.id === document.id ? [{ ...linkOf(other), relation }] : [])),
  );
  // „Нов документ на негово място“ is offered while no document made in its place stands.
  const replaceable = document.status === 'void' && !document.fillsGap && !related.some((other) => other.relation === 'replaces' && other.state !== 'voided');
  // What the credit notes took of an issued invoice and the invoices carry of an issued proforma (ЗДДС чл. 115).
  const issued = [...documents.values()].filter((other) => other.status === 'issued');
  const sum = (relation: 'corrects' | 'basedOn', kind: SalesDocument['kind']) =>
    issued.filter((other) => other[relation]?.id === document.id && other.kind === kind).reduce((total, other) => total + other.totals.grossCents, 0);
  const gross = document.totals.grossCents;
  const balance =
    document.status !== 'issued'
      ? null
      : document.kind === 'invoice'
        ? { doneCents: sum('corrects', 'credit_note'), remainingCents: gross + sum('corrects', 'debit_note') - sum('corrects', 'credit_note') }
        : document.kind === 'proforma'
          ? { doneCents: sum('basedOn', 'invoice'), remainingCents: gross - sum('basedOn', 'invoice') }
          : null;
  return { ...document, related, replaceable, balance };
}

function draftOf(id: string, version: number, fields: Fields, number: string, startsSequence: boolean, made: Made = INVOICE): SalesDocument {
  const lines = fields.lines.map((line) => ({ ...line, vatRateBp: RATE_BP, netCents: netCentsOf(line.quantity, line.unitPrice) }));
  const netCents = lines.reduce((sum, line) => sum + line.netCents, 0);
  // The VAT once, from the sum of the lines (ADR-0006); the mock knows one treatment, 20%.
  const vatCents = Number((BigInt(netCents) * BigInt(RATE_BP) + 5_000n) / 10_000n);
  const first = lines[0];
  const days = Math.round((Date.parse(fields.issueDate) - Date.parse(fields.taxEventDate)) / DAY_MS);
  const problems = problemsOf(fields);
  if (isNote(made.kind) && (fields.reason ?? '').trim() === '') problems.push({ field: 'reason', text: 'Напиши основанието за известието.' });
  // A note takes the rate of its invoice (the made-up one, of the day of the invoice) unless the one for its own date
  // is chosen.
  const rateBasis = isNote(made.kind) ? (fields.rateBasis ?? made.rateBasis ?? 'invoice') : 'tax_event_date';
  const invoiceRate = isNote(made.kind) && made.corrects !== null && fields.currency !== EURO ? { rate: MOCK_RATE, rateDate: made.corrects.issueDate } : null;
  const rateDate = rateBasis === 'invoice' && invoiceRate !== null ? invoiceRate.rateDate : fields.taxEventDate;
  return {
    id,
    ...made,
    status: 'draft',
    state: 'draft',
    number,
    startsSequence,
    counterpartyId: fields.counterpartyId,
    counterparty: fields.counterpartyId === null ? null : COUNTERPARTY,
    counterpartyType: fields.counterpartyId === null ? null : 'bg_company',
    issuer: fields.bankAccountId === null ? { ...ISSUER, iban: null, bankName: null } : ISSUER,
    issueDate: fields.issueDate,
    taxEventDate: fields.taxEventDate,
    dueDate: fields.dueDate,
    paidOn: null,
    voidReason: null,
    voidedOn: null,
    voidedBy: null,
    fillsGap: false,
    reason: isNote(made.kind) ? fields.reason : null,
    related: [],
    replaceable: false,
    balance: null,
    treatmentDate: fields.taxEventDate,
    currency: fields.currency,
    paymentMethod: fields.paymentMethod,
    orderReference: fields.orderReference,
    bankAccountId: fields.bankAccountId,
    note: fields.note,
    freeLegalBasis: fields.freeLegalBasis,
    lines,
    totals: { netCents, vatCents, grossCents: netCents + vatCents },
    // A made-up rate for every other currency: 1.1 units for a euro, of the day of the tax event.
    euro:
      fields.currency === EURO
        ? null
        : { rate: MOCK_RATE, rateDate, netCents: inEuro(netCents), vatCents: inEuro(vatCents), grossCents: inEuro(netCents) + inEuro(vatCents) },
    rateBasis,
    invoiceRate,
    vatBreakdown: first === undefined ? [] : [{ vatTreatmentId: first.vatTreatmentId, title: '20%', vatRateBp: RATE_BP, legalBasis: null, netCents, vatCents }],
    warnings: days > LATE_AFTER_DAYS ? [{ code: 'LATE_INVOICE', message: lateInvoiceMessage(days) }] : [],
    // The mock knows one kind of counterparty and one treatment: no VAT moves.
    vatChanges: [],
    problems,
    vatPeriod: null,
    issuedAt: null,
    issuedBy: null,
    version,
  };
}

function wrong(schema: z.ZodType, error: z.ZodError, input: unknown) {
  return validationFailed(fieldErrorsOf(schema, error.issues, input));
}

function wrongParams(error: z.ZodError) {
  const fields: FieldError[] = error.issues.map((i) => ({ path: i.path.map(String).join('.'), code: i.code, message: i.message }));
  return validationFailed(fields);
}

function notFound() {
  return errorAnswer(404, 'NOT_FOUND', SALES_DOCUMENT_NOT_FOUND_MESSAGE);
}

const LIST = '*/api/v1/companies/:companyId/sales-documents';
const ONE = `${LIST}/:documentId`;

export const salesDocumentsHandlers = [
  http.get(LIST, ({ params, request }) => {
    const query = salesDocumentsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return wrongParams(query.error);
    const { q, kind, state } = query.data;
    const text = (q ?? '').toLocaleLowerCase('bg');
    const all = [...documentsOf(String(params['companyId'])).values()];
    const ofKind = (document: SalesDocument): boolean => kind === undefined || (kind === 'notes' ? isNote(document.kind) : document.kind === kind);
    const found = all
      .filter(ofKind)
      .filter((document) => state === undefined || (state === 'unpaid' ? document.state === 'unpaid' || document.state === 'overdue' : document.state === state))
      .filter((document) => `${document.number} ${document.counterparty?.name ?? ''}`.toLocaleLowerCase('bg').includes(text))
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.number.localeCompare(a.number));
    const months = new Map<string, number>();
    for (const document of found) {
      const month = document.issueDate.slice(0, 7);
      const sign = document.kind === 'credit_note' ? -1 : 1;
      months.set(month, (months.get(month) ?? 0) + (document.status === 'issued' && document.kind !== 'proforma' ? sign * document.totals.grossCents : 0));
    }
    const register: SalesRegister = {
      items: found.map((document) => ({
        type: 'document',
        id: document.id,
        kind: document.kind,
        number: document.number,
        issueDate: document.issueDate,
        counterpartyName: document.counterparty?.name ?? null,
        state: document.state,
        currency: document.currency,
        grossCents: document.kind === 'credit_note' ? -document.totals.grossCents : document.totals.grossCents,
      })),
      nextCursor: null,
      months: [...months].map(([month, issuedEurCents]) => ({ month, issuedEurCents })),
      documentCount: all.length,
    };
    return HttpResponse.json(register);
  }),

  // „Фактура“ and „Проформа“: a draft at once, with the next number of its sequence, today's date, the payment in 14
  // days (a proforma in 7) and one empty line.
  http.post(LIST, async ({ params, request }) => {
    const refused = withoutKey(request);
    if (refused !== null) return refused;
    const body = await jsonBody(request);
    const input = createSalesDocumentSchema.safeParse(body);
    if (!input.success) return wrong(createSalesDocumentSchema, input.error, body);
    const documents = documentsOf(String(params['companyId']));
    const { kind } = input.data;
    const number = nextNumber(documents, kind);
    const fields: Fields = {
      counterpartyId: null,
      issueDate: today(),
      taxEventDate: today(),
      dueDate: daysFromToday(kind === 'proforma' ? PROFORMA_DUE_DAYS : DUE_DAYS),
      currency: EURO,
      paymentMethod: 'bank_transfer',
      orderReference: null,
      bankAccountId: null,
      note: null,
      freeLegalBasis: null,
      reason: null,
      lines: [{ productId: null, description: '', unitCode: 'H87', quantity: '1', unitPrice: null, vatTreatmentId: STANDARD_RATE_ID, saveAsProduct: true }],
    };
    const draft = draftOf(crypto.randomUUID(), 1, fields, number, number === FIRST_NUMBER, { ...INVOICE, kind });
    documents.set(draft.id, draft);
    return HttpResponse.json(draft, { status: 201 });
  }),

  // Before the routes of one document: MSW takes the first handler that matches, and "void-number" is not an id.
  http.post(`${LIST}/void-number`, async ({ params, request }) => {
    const refused = withoutKey(request);
    if (refused !== null) return refused;
    const body = await jsonBody(request);
    const input = voidNumberSchema.safeParse(body);
    if (!input.success) return wrongParams(input.error);
    const documents = documentsOf(String(params['companyId']));
    if ([...documents.values()].some((document) => document.number === input.data.number)) {
      return errorAnswer(422, 'NUMBER_NOT_A_GAP', 'Този номер не е пропуск в поредицата');
    }
    const fields: Fields = { counterpartyId: null, issueDate: today(), taxEventDate: today(), dueDate: null, currency: EURO, paymentMethod: 'bank_transfer', orderReference: null, bankAccountId: null, note: null, freeLegalBasis: null, lines: [], reason: null };
    const voided: SalesDocument = { ...draftOf(crypto.randomUUID(), 1, fields, input.data.number, false), status: 'void', state: 'voided', voidReason: 'Анулиран номер, запълва пропуск', voidedOn: today(), voidedBy: ISSUED_BY, fillsGap: true, problems: [] };
    documents.set(voided.id, voided);
    return HttpResponse.json(voided, { status: 201 });
  }),

  http.get(ONE, ({ params }) => {
    const path = salesDocumentParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const documents = documentsOf(path.data.companyId);
    const document = documents.get(path.data.documentId);
    return document === undefined ? notFound() : HttpResponse.json(withRelated(documents, document));
  }),

  http.patch(ONE, async ({ params, request }) => {
    const path = salesDocumentParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const body = await jsonBody(request);
    const input = updateSalesDocumentSchema.safeParse(body);
    if (!input.success) return wrong(updateSalesDocumentSchema, input.error, body);
    const documents = documentsOf(path.data.companyId);
    const current = documents.get(path.data.documentId);
    if (current === undefined) return notFound();
    if (current.status !== 'draft') return errorAnswer(409, 'ALREADY_ISSUED', alreadyIssuedMessage(current.number));
    if (current.version !== input.data.version) return errorAnswer(409, 'VERSION_CONFLICT', SALES_DOCUMENT_VERSION_CONFLICT_MESSAGE, { current });
    const { fillGap, ...fields } = input.data;
    let number = input.data.number ?? current.number;
    if (!/^(?=\d*[1-9])\d{10}$/.test(number)) return validationFailed([{ path: 'number', code: 'NUMBER_INVALID', message: 'Номерът е десет цифри' }]);
    if ([...documents.values()].some((other) => other.id !== current.id && sameSequence(other.kind, current.kind) && other.number === number)) {
      return validationFailed([{ path: 'number', code: 'NUMBER_TAKEN', message: `Номер ${number} вече е на друг документ` }]);
    }
    const others = [...documents.values()].filter((other) => other.id !== current.id && sameSequence(other.kind, current.kind)).map((other) => Number(other.number));
    // A gap of the invoices is taken only after the person confirms: until then the draft keeps its number and the
    // answer carries the warning.
    const gap = number !== current.number && current.kind !== 'proforma' && others.length > 0 && Number(number) > Math.min(...others) && Number(number) < Math.max(...others);
    const asked = number;
    if (gap && !fillGap) number = current.number;
    const changed = draftOf(current.id, current.version + 1, fields, number, others.length === 0 && number === FIRST_NUMBER, current);
    const answer: SalesDocument =
      gap && !fillGap ? { ...changed, warnings: [...changed.warnings, { code: 'NUMBER_FILLS_GAP', message: `Номер ${asked} е пропуснат. Документът ще го запълни.` }] } : changed;
    documents.set(changed.id, changed);
    return HttpResponse.json(answer);
  }),

  http.delete(ONE, ({ params }) => {
    const path = salesDocumentParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const documents = documentsOf(path.data.companyId);
    const current = documents.get(path.data.documentId);
    if (current === undefined) return notFound();
    if (current.status !== 'draft') return errorAnswer(409, 'ALREADY_ISSUED', alreadyIssuedMessage(current.number));
    documents.delete(current.id);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${ONE}/issue`, async ({ params, request }) => {
    const refused = withoutKey(request);
    if (refused !== null) return refused;
    const path = salesDocumentParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const body = await jsonBody(request);
    const input = issueSalesDocumentSchema.safeParse(body);
    if (!input.success) return wrong(issueSalesDocumentSchema, input.error, body);
    const documents = documentsOf(path.data.companyId);
    const current = documents.get(path.data.documentId);
    if (current === undefined) return notFound();
    if (current.status !== 'draft') return errorAnswer(409, 'ALREADY_ISSUED', alreadyIssuedMessage(current.number));
    if (current.version !== input.data.version) return errorAnswer(409, 'VERSION_CONFLICT', SALES_DOCUMENT_VERSION_CONFLICT_MESSAGE, { current });
    if (current.problems.length > 0) return errorAnswer(422, 'NOT_READY_TO_ISSUE', NOT_READY_TO_ISSUE_MESSAGE, { problems: current.problems });
    // The document keeps the number of its draft.
    const issued: SalesDocument = {
      ...current,
      status: 'issued',
      state: 'unpaid',
      startsSequence: false,
      // A proforma is not a tax document: it has no month of the VAT.
      vatPeriod: current.kind === 'proforma' ? null : current.issueDate.slice(0, 7),
      issuedAt: new Date().toISOString(),
      issuedBy: ISSUED_BY,
      version: current.version + 1,
    };
    documents.set(issued.id, issued);
    return HttpResponse.json(issued);
  }),

  http.put(`${ONE}/payment`, async ({ params, request }) => {
    const path = salesDocumentParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const input = salesDocumentPaymentSchema.safeParse(await jsonBody(request));
    if (!input.success) return wrongParams(input.error);
    const documents = documentsOf(path.data.companyId);
    const current = documents.get(path.data.documentId);
    if (current === undefined) return notFound();
    if (current.status === 'draft') return errorAnswer(409, 'NOT_ISSUED', NOT_ISSUED_MESSAGE);
    if (current.status === 'void') return errorAnswer(422, 'DOCUMENT_VOID', 'Документът е анулиран');
    const paidOn = input.data.paid ? (current.paidOn ?? today()) : null;
    const changed: SalesDocument = { ...current, paidOn, state: paidOn === null ? 'unpaid' : 'paid', version: current.version + 1 };
    documents.set(changed.id, changed);
    return HttpResponse.json(changed);
  }),

  // „Анулирай“: only an issued document, with a reason; an invoice with an issued note waits for the note.
  http.post(`${ONE}/void`, async ({ params, request }) => {
    const refused = withoutKey(request);
    if (refused !== null) return refused;
    const path = salesDocumentParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const body = await jsonBody(request);
    const input = voidSalesDocumentSchema.safeParse(body);
    if (!input.success) return wrong(voidSalesDocumentSchema, input.error, body);
    const documents = documentsOf(path.data.companyId);
    const current = documents.get(path.data.documentId);
    if (current === undefined) return notFound();
    if (current.status === 'draft') return errorAnswer(409, 'NOT_ISSUED', 'Чернова не се анулира: изтрий я');
    if (current.status === 'void') return errorAnswer(422, 'DOCUMENT_VOID', 'Документът вече е анулиран');
    const note = [...documents.values()].find((other) => other.corrects?.id === current.id && other.status === 'issued');
    if (note !== undefined) return errorAnswer(422, 'HAS_ISSUED_NOTE', `Към фактурата има издадено известие № ${note.number}. Анулирай първо него.`);
    const voided: SalesDocument = { ...current, status: 'void', state: 'voided', voidReason: input.data.reason, voidedOn: today(), voidedBy: ISSUED_BY, version: current.version + 1 };
    documents.set(voided.id, voided);
    return HttpResponse.json(withRelated(documents, voided));
  }),

  // „КИ“, „ДИ“, „Фактура по нея“ and „Нов документ на негово място“: a draft made from the document, tied to it.
  ...(['notes', 'invoice', 'replacement'] as const).map((route) =>
    http.post(`${ONE}/${route}`, async ({ params, request }) => {
      const refused = withoutKey(request);
      if (refused !== null) return refused;
      const path = salesDocumentParamsSchema.safeParse(params);
      if (!path.success) return wrongParams(path.error);
      const documents = documentsOf(path.data.companyId);
      const source = documents.get(path.data.documentId);
      if (source === undefined) return notFound();
      let made: Made;
      if (route === 'notes') {
        const body = await jsonBody(request);
        const input = createSalesNoteSchema.safeParse(body);
        if (!input.success) return wrong(createSalesNoteSchema, input.error, body);
        if (source.kind !== 'invoice') return errorAnswer(422, 'NOT_AN_INVOICE', 'Известие се прави само към издадена фактура');
        if (source.status !== 'issued') return errorAnswer(source.status === 'draft' ? 409 : 422, source.status === 'draft' ? 'NOT_ISSUED' : 'DOCUMENT_VOID', 'Известие се прави само към издадена фактура');
        made = { ...INVOICE, kind: input.data.kind, corrects: linkOf(source) };
      } else if (route === 'invoice') {
        if (source.kind !== 'proforma') return errorAnswer(422, 'NOT_A_PROFORMA', 'Фактура се прави само по издадена проформа');
        if (source.status !== 'issued') return errorAnswer(source.status === 'draft' ? 409 : 422, source.status === 'draft' ? 'NOT_ISSUED' : 'DOCUMENT_VOID', 'Фактура се прави само по издадена проформа');
        made = { ...INVOICE, basedOn: linkOf(source) };
      } else {
        if (source.status !== 'void') return errorAnswer(422, 'NOT_VOID', 'Нов документ се прави само на мястото на анулиран');
        if (source.fillsGap) return errorAnswer(422, 'FILLS_GAP', 'Този документ запълва пропуск в номерацията: на негово място няма нов');
        const standing = [...documents.values()].find((other) => other.replaces?.id === source.id && other.status !== 'void');
        if (standing !== undefined) {
          return errorAnswer(422, 'ALREADY_REPLACED', `На мястото на този документ вече ${standing.status === 'draft' ? 'има чернова' : 'е издаден'} № ${standing.number}`);
        }
        made = { kind: source.kind, corrects: source.corrects, basedOn: source.basedOn, replaces: linkOf(source) };
      }
      const copied = route === 'notes' && made.kind === 'debit_note' ? [{ productId: null, description: '', unitCode: 'H87' as const, quantity: '1', unitPrice: null, vatTreatmentId: STANDARD_RATE_ID, saveAsProduct: true }] : source.lines;
      const fields: Fields = {
        counterpartyId: source.counterpartyId,
        issueDate: today(),
        taxEventDate: today(),
        dueDate: daysFromToday(made.kind === 'proforma' ? PROFORMA_DUE_DAYS : DUE_DAYS),
        currency: source.currency,
        paymentMethod: source.paymentMethod,
        orderReference: route === 'replacement' ? source.orderReference : null,
        bankAccountId: source.bankAccountId,
        note: route === 'replacement' ? source.note : null,
        freeLegalBasis: source.freeLegalBasis,
        reason: route === 'replacement' ? source.reason : null,
        lines: copied.map(({ productId, description, unitCode, quantity, unitPrice, vatTreatmentId, saveAsProduct }) => ({ productId, description, unitCode, quantity, unitPrice, vatTreatmentId, saveAsProduct })),
      };
      const draft = draftOf(crypto.randomUUID(), 1, fields, nextNumber(documents, made.kind), false, made);
      documents.set(draft.id, draft);
      return HttpResponse.json(draft, { status: 201 });
    }),
  ),

  http.get(`${ONE}/pdf`, ({ params }) => {
    const path = salesDocumentParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const document = documentsOf(path.data.companyId).get(path.data.documentId);
    if (document === undefined) return notFound();
    if (document.status === 'draft') return errorAnswer(409, 'NOT_ISSUED', NOT_ISSUED_MESSAGE);
    // The file at once, as the api makes it at the click: a PDF of one empty page stands for it.
    const pdf: SalesDocumentPdf = { fileName: `${PDF_NAME_OF[document.kind] ?? 'faktura'}-${document.number}.pdf`, contentBase64: MOCK_PDF_BASE64 };
    return HttpResponse.json(pdf);
  }),

  // „Покажи документа“: the sheet is the rule of the api (packages/domain: sheet); here a short one stands for it.
  http.get(`${ONE}/sheet`, ({ params }) => {
    const path = salesDocumentParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const document = documentsOf(path.data.companyId).get(path.data.documentId);
    if (document === undefined) return notFound();
    if (document.status === 'draft') return errorAnswer(409, 'NOT_ISSUED', NOT_ISSUED_MESSAGE);
    const cents = (value: number): string => (value / 100).toFixed(2).replace('.', ',');
    const side = (label: string, party: { readonly name: string; readonly address: string | null } | null) => ({
      label,
      name: party?.name ?? '',
      details: party === null || party.address === null ? [] : [`Адрес: ${party.address}`],
    });
    // A void number that fills a gap: the company, the number, the day, the stamp and the reason, and nothing else.
    const gap = document.fillsGap;
    const sheet: DocumentSheet = {
      title: SHEET_TITLE_OF[document.kind] ?? 'ФАКТУРА',
      copy: document.kind === 'proforma' || gap ? null : 'ОРИГИНАЛ',
      stamp: document.status === 'void' ? 'АНУЛИРАНА' : null,
      voidReason: document.voidReason === null ? null : `Причина за анулиране: ${document.voidReason}`,
      link: document.corrects === null ? null : `Към фактура № ${document.corrects.number} от ${bgDate(document.corrects.issueDate)}`,
      facts: [
        { label: 'Номер', value: document.number },
        { label: gap ? 'Дата на анулиране' : 'Дата на издаване', value: bgDate(document.issueDate) },
      ],
      supplier: side(gap ? 'Издател' : 'Доставчик', document.issuer),
      recipient: gap ? null : side('Получател', document.counterparty),
      columns: gap ? [] : ['№', 'Описание', 'Мярка', 'Количество', 'Ед. цена', 'ДДС', 'Стойност'].map((title, index) => ({ title, align: index < 2 ? ('left' as const) : ('right' as const) })),
      rows: document.lines.map((line, index) => [String(index + 1), line.description, line.unitCode, line.quantity, line.unitPrice ?? '', '20%', cents(line.netCents)]),
      sums: gap
        ? []
        : [
            { label: 'Общо ДДС', value: cents(document.totals.vatCents), strong: false },
            { label: 'Сума за плащане', value: `${cents(document.totals.grossCents)} ${document.currency}`, strong: true },
          ],
      grounds: [],
      remarks: [],
      reason: document.reason === null ? null : `Основание: ${document.reason}`,
      note: document.note,
      issuedBy: null,
    };
    return HttpResponse.json(sheet);
  }),

  http.get(`${ONE}/voiding-protocol`, ({ params }) => {
    const path = salesDocumentParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const document = documentsOf(path.data.companyId).get(path.data.documentId);
    if (document === undefined) return notFound();
    if (document.status !== 'void') return errorAnswer(422, 'NOT_VOID', 'Протокол за анулиране има само анулиран документ');
    if (document.fillsGap) return errorAnswer(422, 'FILLS_GAP', 'Този документ запълва пропуск в номерацията: с номера му нищо не е издавано и протокол няма');
    const pdf: VoidingProtocolPdf = { fileName: `protokol-za-anulirane-${document.number}.pdf`, contentBase64: MOCK_PDF_BASE64 };
    return HttpResponse.json(pdf);
  }),

  http.get(`${ONE}/ubl`, ({ params }) => {
    const path = salesDocumentParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const document = documentsOf(path.data.companyId).get(path.data.documentId);
    if (document === undefined) return notFound();
    if (document.status === 'draft') return errorAnswer(409, 'NOT_ISSUED', NOT_ISSUED_MESSAGE);
    if (document.status === 'void') return errorAnswer(422, 'DOCUMENT_VOID', DOCUMENT_VOID_MESSAGE);
    if (document.kind === 'proforma') return errorAnswer(422, 'NO_UBL', NO_UBL_FOR_PROFORMA_MESSAGE);
    // An empty document of the right kind stands for the file the api makes.
    const root = document.kind === 'credit_note' ? 'CreditNote' : 'Invoice';
    const ubl: SalesDocumentUbl = { fileName: `ubl-${document.number}.xml`, contentBase64: btoa(`<?xml version="1.0" encoding="UTF-8"?>\n<${root}/>\n`) };
    return HttpResponse.json(ubl);
  }),
];
