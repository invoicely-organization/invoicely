import {
  type FieldError,
  type IssuedInvoice,
  NOT_ISSUED_MESSAGE,
  SALES_DOCUMENT_NOT_FOUND_MESSAGE,
  type SalesRegister,
  salesDocumentParamsSchema,
  salesDocumentPaymentSchema,
  salesDocumentsQuerySchema,
  voidNumberSchema,
} from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import type { z } from 'zod';
import { errorAnswer, jsonBody, validationFailed, withoutKey } from './common';
import { invoicesOf } from './issued-invoices.mocks';

// The mocks of the sales documents, over the invoices of issued-invoices.mocks.ts: the register, one document,
// „Платена“ and „Анулирай номера“. The register is the documents by date and number, the newest first, with the months
// and the sums of the issued ones; an issued invoice is „Неплатена“ until „Платена“. The gaps, „Просрочена“ and the rules
// of a number that may be voided are the api's (packages/domain, register and numbering): here there are no gap rows
// and every number without a document is taken for a gap.
const today = (): string => new Date().toISOString().slice(0, 10);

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
    const all = [...invoicesOf(String(params['companyId'])).invoices.values()];
    // Every document of the mock is an invoice.
    const found = (kind === undefined || kind === 'invoice' ? all : [])
      .filter((invoice) => state === undefined || (state === 'unpaid' ? invoice.state === 'unpaid' || invoice.state === 'overdue' : invoice.state === state))
      .filter((invoice) => `${invoice.number} ${invoice.counterparty?.name ?? ''}`.toLocaleLowerCase('bg').includes(text))
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.number.localeCompare(a.number));
    const months = new Map<string, number>();
    for (const invoice of found) {
      const month = invoice.issueDate.slice(0, 7);
      months.set(month, (months.get(month) ?? 0) + (invoice.status === 'issued' ? invoice.totals.grossCents : 0));
    }
    const register: SalesRegister = {
      items: found.map((invoice) => ({
        type: 'document',
        id: invoice.id,
        kind: invoice.kind,
        number: invoice.number,
        issueDate: invoice.issueDate,
        counterpartyName: invoice.counterparty?.name ?? null,
        state: invoice.state,
        currency: invoice.currency,
        grossCents: invoice.totals.grossCents,
      })),
      nextCursor: null,
      months: [...months].map(([month, issuedEurCents]) => ({ month, issuedEurCents })),
      documentCount: all.length,
    };
    return HttpResponse.json(register);
  }),

  // Before the routes of one document: MSW takes the first handler that matches, and "void-number" is not an id.
  http.post(`${LIST}/void-number`, async ({ params, request }) => {
    const refused = withoutKey(request);
    if (refused !== null) return refused;
    const body = await jsonBody(request);
    const input = voidNumberSchema.safeParse(body);
    if (!input.success) return wrongParams(input.error);
    const { invoices } = invoicesOf(String(params['companyId']));
    if ([...invoices.values()].some((invoice) => invoice.number === input.data.number)) {
      return errorAnswer(422, 'NUMBER_NOT_A_GAP', 'Този номер не е пропуск в поредицата');
    }
    const voided: IssuedInvoice = {
      id: crypto.randomUUID(),
      kind: 'invoice',
      status: 'void',
      state: 'voided',
      number: input.data.number,
      startsSequence: false,
      counterpartyId: null,
      counterparty: null,
      issuer: { name: 'Фирма А ЕООД', eik: '203456783', vatNumber: 'BG203456783', address: 'ул. Примерна 1, 1000 София', country: 'BG', iban: null, bankName: null },
      issueDate: today(),
      taxEventDate: today(),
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
    invoices.set(voided.id, voided);
    return HttpResponse.json(voided, { status: 201 });
  }),

  http.get(ONE, ({ params }) => {
    const path = salesDocumentParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const document = invoicesOf(path.data.companyId).invoices.get(path.data.documentId);
    return document === undefined ? notFound() : HttpResponse.json(document);
  }),

  http.put(`${ONE}/payment`, async ({ params, request }) => {
    const path = salesDocumentParamsSchema.safeParse(params);
    if (!path.success) return wrongParams(path.error);
    const input = salesDocumentPaymentSchema.safeParse(await jsonBody(request));
    if (!input.success) return wrongParams(input.error);
    const { invoices } = invoicesOf(path.data.companyId);
    const current = invoices.get(path.data.documentId);
    if (current === undefined) return notFound();
    if (current.status === 'draft') return errorAnswer(409, 'NOT_ISSUED', NOT_ISSUED_MESSAGE);
    if (current.status === 'void') return errorAnswer(422, 'DOCUMENT_VOID', 'Документът е анулиран');
    const paidOn = input.data.paid ? (current.paidOn ?? today()) : null;
    const changed: IssuedInvoice = { ...current, paidOn, state: paidOn === null ? 'unpaid' : 'paid', version: current.version + 1 };
    invoices.set(changed.id, changed);
    return HttpResponse.json(changed);
  }),
];
