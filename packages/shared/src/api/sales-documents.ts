import { z } from 'zod';
import { DOCUMENT_KINDS, SALES_DOCUMENT_KIND_FILTERS, SALES_DOCUMENT_STATES, SALES_DOCUMENT_STATE_FILTERS } from '../enums.ts';
import { IDEMPOTENCY_ERRORS } from './errors.ts';
import { issuedInvoiceSchema } from './issued-invoices.ts';
import {
  centsSchema,
  companyParamsSchema,
  listQuerySchema,
  localDateSchema,
  nextCursorSchema,
  periodSchema,
  sequenceNumberSchema,
  uuidSchema,
} from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The sales documents of a company: the register „Фактури за продажба“, one document, its payment and „Анулирай
// номера“. They take the place of the list and the reading of „issued-invoices“; the draft is still written through
// those routes. The rows, the months and the gaps are made by packages/domain (register); the web only shows them.

export const SALES_DOCUMENTS_PAGE_SIZE = 100;
export const SALES_DOCUMENT_NOT_FOUND_MESSAGE = 'Няма такъв документ';

// The query of the register: a text in the number (with or without its leading zeros) or in the name of the
// counterparty, one kind and one state. Pages of 100 documents, from the newest date down and in a day from the
// largest number down.
export const salesDocumentsQuerySchema = listQuerySchema.extend({
  q: z.string().trim().max(200).optional(),
  kind: z.enum(SALES_DOCUMENT_KIND_FILTERS).optional(),
  state: z.enum(SALES_DOCUMENT_STATE_FILTERS).optional(),
});
export type SalesDocumentsQuery = z.infer<typeof salesDocumentsQuerySchema>;

// A document in the register. `grossCents` is the sum in the currency of the document as the row shows it: of a credit
// note with a minus. The counterparty of an issued document is the one of its snapshot.
export const salesRegisterDocumentSchema = z.object({
  type: z.literal('document'),
  id: uuidSchema,
  kind: z.enum(DOCUMENT_KINDS),
  number: sequenceNumberSchema,
  issueDate: localDateSchema,
  counterpartyName: z.string().nullable(),
  state: z.enum(SALES_DOCUMENT_STATES),
  currency: z.string().regex(/^[A-Z]{3}$/),
  grossCents: centsSchema,
});
export type SalesRegisterDocument = z.infer<typeof salesRegisterDocumentSchema>;

// Numbers of the sequence of the invoices that no document carries, `from` to `to`, where they would be in the
// register; one number when the two are the same, and only then „Анулирай номера“ fills it.
export const salesRegisterGapSchema = z.object({ type: z.literal('gap'), from: sequenceNumberSchema, to: sequenceNumberSchema });
export type SalesRegisterGap = z.infer<typeof salesRegisterGapSchema>;

export const salesRegisterRowSchema = z.discriminatedUnion('type', [salesRegisterDocumentSchema, salesRegisterGapSchema]);
export type SalesRegisterRow = z.infer<typeof salesRegisterRowSchema>;

// A month of the register with the sum of what was issued in it, in euro, of the whole filter and not of the rows read
// so far: the issued invoices and debit notes less the credit notes.
export const salesRegisterMonthSchema = z.object({ month: periodSchema, issuedEurCents: centsSchema });
export type SalesRegisterMonth = z.infer<typeof salesRegisterMonthSchema>;

// A page of the register. A row belongs to the month of its date of issue, a gap to the month of the document under
// it; `months` are the months of the rows of this page. `documentCount` is how many sales documents the company has,
// whatever the filter: 0 is „Още няма документи“.
export const salesRegisterSchema = z.object({
  items: z.array(salesRegisterRowSchema),
  nextCursor: nextCursorSchema,
  months: z.array(salesRegisterMonthSchema),
  documentCount: z.int().min(0),
});
export type SalesRegister = z.infer<typeof salesRegisterSchema>;

export const salesDocumentParamsSchema = companyParamsSchema.extend({ documentId: uuidSchema });

// The body of PUT /sales-documents/{documentId}/payment: paid or not. The day of the payment is today, the day of the
// api in Sofia.
export const salesDocumentPaymentSchema = z.strictObject({ paid: z.boolean() });
export type SalesDocumentPayment = z.infer<typeof salesDocumentPaymentSchema>;

// The body of POST /sales-documents/void-number: the number of a gap, which becomes a void invoice (ADR-0001).
export const voidNumberSchema = z.object({ number: sequenceNumberSchema });
export type VoidNumber = z.infer<typeof voidNumberSchema>;

const DOCUMENTS = '/companies/{companyId}/sales-documents';

export const listSalesDocuments = {
  name: 'listSalesDocuments',
  method: 'GET',
  path: DOCUMENTS,
  module: 'invoicing',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  query: salesDocumentsQuerySchema,
  response: salesRegisterSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// Before the route of one document, so a router that matches in order does not read "void-number" as an id.
export const voidSalesNumber = {
  name: 'voidSalesNumber',
  method: 'POST',
  path: `${DOCUMENTS}/void-number`,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: true,
  params: companyParamsSchema,
  body: voidNumberSchema,
  response: issuedInvoiceSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', ...IDEMPOTENCY_ERRORS, 'NUMBER_NOT_A_GAP'],
} as const satisfies ApiRoute;

export const getSalesDocument = {
  name: 'getSalesDocument',
  method: 'GET',
  path: `${DOCUMENTS}/{documentId}`,
  module: 'invoicing',
  access: 'read',
  idempotencyKey: false,
  params: salesDocumentParamsSchema,
  response: issuedInvoiceSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND'],
} as const satisfies ApiRoute;

export const setSalesDocumentPayment = {
  name: 'setSalesDocumentPayment',
  method: 'PUT',
  path: `${DOCUMENTS}/{documentId}/payment`,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: false,
  params: salesDocumentParamsSchema,
  body: salesDocumentPaymentSchema,
  response: issuedInvoiceSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'NOT_ISSUED', 'DOCUMENT_VOID'],
} as const satisfies ApiRoute;
