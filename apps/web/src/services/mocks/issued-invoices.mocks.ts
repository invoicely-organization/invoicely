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
  refusedNumberMessage,
  saveIssuedInvoiceSchema,
  sequenceNumberOf,
  updateIssuedInvoiceSchema,
} from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import type { z } from 'zod';
import { STORAGE_ORIGIN, errorAnswer, jsonBody, validationFailed, withoutKey } from './common';
import { invoiceSequenceOf, recordIssuedInvoice } from './sequences.mocks';

// The mocks of the issued invoices (INV-219): the list, a draft, the preview of the sums, „Издай“ and the PDF. The
// invoices are kept in memory per company; a company the mock has not seen has none. „Издай“ takes the number written
// in the draft or the next one of the sequence of the mock of the sequences (INV-226). The two sides and the rate are made up: every line is at 20%, the counterparty is
// „Клиент Едно ООД“. The real sums, checks and snapshots are the api's (modules/invoicing).
const RATE_BP = 2000;
const VALID_FOR_MS = 5 * 60 * 1000;
const LATE_AFTER_DAYS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const ISSUED_BY = { id: '0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c01', name: 'Мария Тестова' };
const COUNTERPARTY = { name: 'Клиент Едно ООД', eik: '999000113', vatNumber: 'BG999000113', address: 'ул. Тестова 5, 1000 София', country: 'BG' };
const ISSUER = { name: 'Фирма А ЕООД', eik: '203456783', vatNumber: 'BG203456783', address: 'ул. Примерна 1, 1000 София', country: 'BG' };
const BANK = { iban: 'BG21STSA93000012345678', bankName: 'Банка ДСК' };

interface CompanyInvoices {
  readonly invoices: Map<string, IssuedInvoice>;
  // The ones whose PDF was asked for once: the second question finds it ready.
  readonly pdfAsked: Set<string>;
}

const companies = new Map<string, CompanyInvoices>();

function invoicesOf(companyId: string): CompanyInvoices {
  const found = companies.get(companyId);
  if (found !== undefined) return found;
  const created: CompanyInvoices = { invoices: new Map(), pdfAsked: new Set() };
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

function draftOf(id: string, version: number, input: SaveIssuedInvoice): IssuedInvoice {
  const sums = sumsOf(input);
  return {
    id,
    status: 'draft',
    number: null,
    requestedNumber: input.requestedNumber === null ? null : sequenceNumberOf(input.requestedNumber),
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
    pdf: 'none',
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
      .filter((invoice) => `${invoice.number ?? ''} ${invoice.counterparty?.name ?? ''}`.toLocaleLowerCase('bg').includes(text))
      // The drafts first, then by number, the largest first.
      .sort((a, b) => (b.number ?? '~').localeCompare(a.number ?? '~'))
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
    const draft = draftOf(crypto.randomUUID(), 1, input.data);
    invoicesOf(String(params['companyId'])).invoices.set(draft.id, draft);
    return HttpResponse.json(draft, { status: 201 });
  }),

  // Before the routes of one invoice: MSW takes the first handler that matches, and "preview" is not an id.
  http.post(`${LIST}/preview`, async ({ request }) => {
    const body = await jsonBody(request);
    const input = saveIssuedInvoiceSchema.safeParse(body);
    if (!input.success) return wrong(saveIssuedInvoiceSchema, input.error, body);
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
    const { invoices } = invoicesOf(path.data.companyId);
    const current = invoices.get(path.data.invoiceId);
    if (current === undefined) return notFound();
    if (current.status !== 'draft') return errorAnswer(409, 'ALREADY_ISSUED', alreadyIssuedMessage(current.number ?? ''));
    if (current.version !== input.data.version) {
      return errorAnswer(409, 'VERSION_CONFLICT', INVOICE_VERSION_CONFLICT_MESSAGE, { current });
    }
    const changed = draftOf(current.id, current.version + 1, input.data);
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
    if (current.status !== 'draft') return errorAnswer(409, 'ALREADY_ISSUED', alreadyIssuedMessage(current.number ?? ''));
    if (current.version !== input.data.version) {
      return errorAnswer(409, 'VERSION_CONFLICT', INVOICE_VERSION_CONFLICT_MESSAGE, { current });
    }
    const issuable = issuableInvoiceSchema.safeParse(current);
    if (!issuable.success) return wrong(issuableInvoiceSchema, issuable.error, current);
    // INV-226 (ADR-009 §4): the number written in the draft, only forward; else the next one, or the suggestion for the
    // first invoice.
    const sequence = invoiceSequenceOf(path.data.companyId);
    const next = (sequence.startNumberSetAt === null ? sequence.suggestedStartNumber : sequence.nextNumber) ?? sequenceNumberOf('1');
    const refusal = current.requestedNumber === null ? null : refusedNumberMessage(sequence.lastNumber, next, current.requestedNumber);
    if (refusal !== null) return errorAnswer(422, 'NUMBER_NOT_AFTER_LAST', refusal);
    const number = current.requestedNumber ?? next;
    const issued: IssuedInvoice = {
      ...current,
      status: 'issued',
      number,
      vatPeriod: current.issueDate.slice(0, 7),
      issuedAt: new Date().toISOString(),
      issuedBy: ISSUED_BY,
      pdf: 'pending',
      version: current.version + 1,
    };
    recordIssuedInvoice(path.data.companyId, number, current.issueDate);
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
    // The first question finds the PDF still being made, the next one ready.
    if (!company.pdfAsked.has(invoice.id)) {
      company.pdfAsked.add(invoice.id);
      const pending: IssuedInvoicePdf = { status: 'pending' };
      return HttpResponse.json(pending);
    }
    company.invoices.set(invoice.id, { ...invoice, pdf: 'ready' });
    const ready: IssuedInvoicePdf = {
      status: 'ready',
      url: `${STORAGE_ORIGIN}object/sign/company-files/faktura-${invoice.number ?? ''}.pdf?token=mock`,
      expiresAt: new Date(Date.now() + VALID_FOR_MS).toISOString(),
    };
    return HttpResponse.json(ready);
  }),
];
