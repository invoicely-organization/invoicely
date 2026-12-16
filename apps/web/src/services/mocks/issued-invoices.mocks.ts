import {
  type FieldError,
  INVOICE_CURRENCY,
  INVOICE_NOT_FOUND_MESSAGE,
  INVOICE_VERSION_CONFLICT_MESSAGE,
  type InvoicePreview,
  type IssuedInvoice,
  type IssuedInvoiceListItem,
  type IssuedInvoicePdf,
  NOT_ISSUED_MESSAGE,
  type SaveIssuedInvoice,
  alreadyIssuedMessage,
  fieldErrorsOf,
  issuableInvoiceSchema,
  issueInvoiceSchema,
  issuedInvoiceParamsSchema,
  issuedInvoicesQuerySchema,
  lateInvoiceMessage,
  previewIssuedInvoiceSchema,
  saveIssuedInvoiceSchema,
  updateIssuedInvoiceSchema,
} from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import type { z } from 'zod';
import { errorAnswer, jsonBody, validationFailed, withoutKey } from './common';

// The mocks of the issued invoices: the list, a draft, the preview of the sums, „Издай“ and the PDF. The
// invoices are kept in memory per company; a company the mock has not seen has none. A draft has its number from the
// start: the one written in it, else the largest number of the company plus one; a number of another invoice and one
// that is not ten digits are refused, and „Издай“ keeps the number. The order of the dates and the gaps are the api's
// (packages/domain, numbering). The two sides and the rate are made up: every line is at 20%, the counterparty is
// „Клиент Едно ООД“. The real sums, checks and snapshots are the api's (modules/invoicing).
const RATE_BP = 2000;
// A PDF of one empty page stands for the file the api draws.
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
const LATE_AFTER_DAYS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const ISSUED_BY = { id: '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c01', name: 'Мария Тестова' };
const COUNTERPARTY = { name: 'Клиент Едно ООД', eik: '999000113', vatNumber: 'BG999000113', address: 'ул. Тестова 5, 1000 София', country: 'BG' };
const ISSUER = { name: 'Фирма А ЕООД', eik: '203456783', vatNumber: 'BG203456783', address: 'ул. Примерна 1, 1000 София', country: 'BG' };
const BANK = { iban: 'BG21STSA93000012345678', bankName: 'Банка ДСК' };

interface CompanyInvoices {
  readonly invoices: Map<string, IssuedInvoice>;
}

const companies = new Map<string, CompanyInvoices>();

function invoicesOf(companyId: string): CompanyInvoices {
  const found = companies.get(companyId);
  if (found !== undefined) return found;
  const created: CompanyInvoices = { invoices: new Map() };
  companies.set(companyId, created);
  return created;
}

// "33.3333" as a whole number of ten-thousandths; the schema let only such a text through.
function tenThousandths(decimal: string): bigint {
  const [whole = '0', fraction = ''] = decimal.split('.');
  return BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4, '0'));
}

// A plausible value of a line in cents, the half up: whole numbers only, as every sum of the contract.
function netCentsOf(quantity: string, unitPrice: string): number {
  return Number((tenThousandths(quantity) * tenThousandths(unitPrice) + 500_000n) / 1_000_000n);
}

function sumsOf(input: SaveIssuedInvoice): InvoicePreview {
  const lines = input.lines.map((line) => {
    const netCents = netCentsOf(line.quantity, line.unitPrice);
    const vatCents = Number((BigInt(netCents) * BigInt(RATE_BP) + 5_000n) / 10_000n);
    return { netCents, vatCents, grossCents: netCents + vatCents };
  });
  const netCents = lines.reduce((sum, line) => sum + line.netCents, 0);
  const vatCents = lines.reduce((sum, line) => sum + line.vatCents, 0);
  const first = input.lines[0];
  const days = Math.round((Date.parse(input.issueDate) - Date.parse(input.taxEventDate)) / DAY_MS);
  return {
    lines,
    netCents,
    vatCents,
    grossCents: netCents + vatCents,
    vatBreakdown:
      first === undefined
        ? []
        : [{ vatTreatmentId: first.vatTreatmentId, title: '20%', vatRateBp: RATE_BP, legalBasis: null, netCents, vatCents }],
    warnings: days > LATE_AFTER_DAYS ? [{ code: 'LATE_INVOICE', message: lateInvoiceMessage(days) }] : [],
  };
}

const FIRST_NUMBER = '0000000001';

// The number a draft is saved with, or why the number written in it is refused; `own` is the draft itself, when saved.
function numberOf(company: CompanyInvoices, input: SaveIssuedInvoice, own: IssuedInvoice | null): string | FieldError {
  const others = [...company.invoices.values()].filter((invoice) => invoice.id !== own?.id).map((invoice) => invoice.number);
  if (input.number === null) {
    return own?.number ?? (others.length === 0 ? FIRST_NUMBER : String(Math.max(...others.map(Number)) + 1).padStart(10, '0'));
  }
  if (!/^(?=\d*[1-9])\d{10}$/.test(input.number)) return { path: 'number', code: 'NUMBER_INVALID', message: 'Номерът е десет цифри' };
  if (others.includes(input.number)) {
    return { path: 'number', code: 'NUMBER_TAKEN', message: `Номер ${input.number} вече е на друг документ` };
  }
  return input.number;
}

function draftOf(id: string, version: number, input: SaveIssuedInvoice, number: string, startsSequence: boolean): IssuedInvoice {
  const sums = sumsOf(input);
  return {
    id,
    status: 'draft',
    number,
    startsSequence,
    counterpartyId: input.counterpartyId,
    counterparty: input.counterpartyId === null ? null : COUNTERPARTY,
    issuer: { ...ISSUER, iban: input.bankAccountId === null ? null : BANK.iban, bankName: input.bankAccountId === null ? null : BANK.bankName },
    issueDate: input.issueDate,
    taxEventDate: input.taxEventDate,
    dueDate: input.dueDate,
    currency: INVOICE_CURRENCY,
    bankAccountId: input.bankAccountId,
    note: input.note,
    lines: input.lines.map((line, index) => ({
      ...line,
      vatRateBp: RATE_BP,
      netCents: sums.lines[index]?.netCents ?? 0,
      vatCents: sums.lines[index]?.vatCents ?? 0,
      grossCents: sums.lines[index]?.grossCents ?? 0,
    })),
    totals: { netCents: sums.netCents, vatCents: sums.vatCents, grossCents: sums.grossCents },
    vatBreakdown: sums.vatBreakdown,
    warnings: sums.warnings,
    vatPeriod: null,
    issuedAt: null,
    issuedBy: null,
    version,
  };
}

function listItemOf(invoice: IssuedInvoice): IssuedInvoiceListItem {
  return {
    id: invoice.id,
    status: invoice.status,
    number: invoice.number,
    issueDate: invoice.issueDate,
    counterpartyName: invoice.counterparty?.name ?? null,
    counterpartyVatNumber: invoice.counterparty?.vatNumber ?? null,
    ...invoice.totals,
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
  return errorAnswer(404, 'NOT_FOUND', INVOICE_NOT_FOUND_MESSAGE);
}

const LIST = '*/api/v1/companies/:companyId/issued-invoices';
const ONE = `${LIST}/:invoiceId`;

export const issuedInvoicesHandlers = [
  http.get(LIST, ({ params, request }) => {
    const query = issuedInvoicesQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return wrongParams(query.error);
    const { status, q, from, to } = query.data;
    const text = (q ?? '').toLocaleLowerCase('bg');
    const items = [...invoicesOf(String(params['companyId'])).invoices.values()]
      .filter((invoice) => status === undefined || invoice.status === status)
      .filter((invoice) => from === undefined || invoice.issueDate >= from)
      .filter((invoice) => to === undefined || invoice.issueDate <= to)
      .filter((invoice) => `${invoice.number} ${invoice.counterparty?.name ?? ''}`.toLocaleLowerCase('bg').includes(text))
      // The drafts first, then the issued ones, each by number, the largest first.
      .sort((a, b) => Number(a.status !== 'draft') - Number(b.status !== 'draft') || b.number.localeCompare(a.number))
      .map(listItemOf);
    const issued = items.filter((item) => item.status === 'issued');
    const totals = {
      count: issued.length,
      netCents: issued.reduce((sum, item) => sum + item.netCents, 0),
      vatCents: issued.reduce((sum, item) => sum + item.vatCents, 0),
      grossCents: issued.reduce((sum, item) => sum + item.grossCents, 0),
    };
    return HttpResponse.json({ items, nextCursor: null, totals });
  }),

  http.post(LIST, async ({ params, request }) => {
    const refused = withoutKey(request);
    if (refused !== null) return refused;
    const body = await jsonBody(request);
    const input = saveIssuedInvoiceSchema.safeParse(body);
    if (!input.success) return wrong(saveIssuedInvoiceSchema, input.error, body);
    const company = invoicesOf(String(params['companyId']));
    const number = numberOf(company, input.data, null);
    if (typeof number !== 'string') return validationFailed([number]);
    const draft = draftOf(crypto.randomUUID(), 1, input.data, number, company.invoices.size === 0 && number === FIRST_NUMBER);
    company.invoices.set(draft.id, draft);
    return HttpResponse.json(draft, { status: 201 });
  }),

  // Before the routes of one invoice: MSW takes the first handler that matches, and "preview" is not an id.
  http.post(`${LIST}/preview`, async ({ request }) => {
    const body = await jsonBody(request);
    const input = previewIssuedInvoiceSchema.safeParse(body);
    if (!input.success) return wrong(previewIssuedInvoiceSchema, input.error, body);
    return HttpResponse.json(sumsOf(input.data));
  }),

  http.get(ONE, ({ params }) => {
    const path = issuedInvoiceParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const invoice = invoicesOf(path.data.companyId).invoices.get(path.data.invoiceId);
    return invoice === undefined ? notFound() : HttpResponse.json(invoice);
  }),

  http.patch(ONE, async ({ params, request }) => {
    const path = issuedInvoiceParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const body = await jsonBody(request);
    const input = updateIssuedInvoiceSchema.safeParse(body);
    if (!input.success) return wrong(updateIssuedInvoiceSchema, input.error, body);
    const company = invoicesOf(path.data.companyId);
    const { invoices } = company;
    const current = invoices.get(path.data.invoiceId);
    if (current === undefined) return notFound();
    if (current.status !== 'draft') return errorAnswer(409, 'ALREADY_ISSUED', alreadyIssuedMessage(current.number));
    if (current.version !== input.data.version) {
      return errorAnswer(409, 'VERSION_CONFLICT', INVOICE_VERSION_CONFLICT_MESSAGE, { current });
    }
    const number = numberOf(company, input.data, current);
    if (typeof number !== 'string') return validationFailed([number]);
    const changed = draftOf(current.id, current.version + 1, input.data, number, invoices.size === 1 && number === FIRST_NUMBER);
    invoices.set(changed.id, changed);
    return HttpResponse.json(changed);
  }),

  http.post(`${ONE}/issue`, async ({ params, request }) => {
    const refused = withoutKey(request);
    if (refused !== null) return refused;
    const path = issuedInvoiceParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const body = await jsonBody(request);
    const input = issueInvoiceSchema.safeParse(body);
    if (!input.success) return wrong(issueInvoiceSchema, input.error, body);
    const company = invoicesOf(path.data.companyId);
    const current = company.invoices.get(path.data.invoiceId);
    if (current === undefined) return notFound();
    if (current.status !== 'draft') return errorAnswer(409, 'ALREADY_ISSUED', alreadyIssuedMessage(current.number));
    if (current.version !== input.data.version) {
      return errorAnswer(409, 'VERSION_CONFLICT', INVOICE_VERSION_CONFLICT_MESSAGE, { current });
    }
    const issuable = issuableInvoiceSchema.safeParse(current);
    if (!issuable.success) return wrong(issuableInvoiceSchema, issuable.error, current);
    // The invoice keeps the number of its draft.
    const issued: IssuedInvoice = {
      ...current,
      status: 'issued',
      startsSequence: false,
      vatPeriod: current.issueDate.slice(0, 7),
      issuedAt: new Date().toISOString(),
      issuedBy: ISSUED_BY,
      version: current.version + 1,
    };
    company.invoices.set(issued.id, issued);
    return HttpResponse.json(issued);
  }),

  http.get(`${ONE}/pdf`, ({ params }) => {
    const path = issuedInvoiceParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const company = invoicesOf(path.data.companyId);
    const invoice = company.invoices.get(path.data.invoiceId);
    if (invoice === undefined) return notFound();
    if (invoice.status === 'draft') return errorAnswer(409, 'NOT_ISSUED', NOT_ISSUED_MESSAGE);
    // The file at once, as the api makes it at the click: a PDF of one empty page stands for it.
    const pdf: IssuedInvoicePdf = { fileName: `faktura-${invoice.number}.pdf`, contentBase64: MOCK_PDF_BASE64 };
    return HttpResponse.json(pdf);
  }),
];
