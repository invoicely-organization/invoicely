import { z } from 'zod';
import { ISSUED_DOCUMENT_STATUSES, UNITS, type UnitCode } from '../enums.ts';
import { IDEMPOTENCY_ERRORS } from './errors.ts';
import {
  REQUIRED_FIELD_MESSAGE,
  amountTotalsSchema,
  centsSchema,
  companyParamsSchema,
  listQuerySchema,
  listWithTotalsOf,
  localDateSchema,
  momentSchema,
  periodSchema,
  sequenceNumberSchema,
  userRefSchema,
  uuidSchema,
  vatRateBpSchema,
  versionSchema,
} from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The sales invoices of a company: a draft is saved as it is and has its number from the start (ADR-0001); „Издай“
// keeps that number and gives it the snapshots of the two sides and a PDF, and after that it is not changed. The rows are `documents` and `document_lines` of module documents. The
// currency of an invoice is the euro for now.

export const INVOICE_CURRENCY = 'EUR';
export const INVOICE_NOTE_MAX_LENGTH = 500;
export const INVOICE_LINE_DESCRIPTION_MAX_LENGTH = 300;
export const ISSUED_INVOICES_PAGE_SIZE = 100;
export const MAX_DOCUMENT_LINES = 200;

// The texts of the errors and of the warning.
export const CHOOSE_COUNTERPARTY_MESSAGE = 'Избери контрагент';
export const ADD_A_LINE_MESSAGE = 'Добави поне един ред';
export const QUANTITY_POSITIVE_MESSAGE = 'Количеството е по-голямо от 0';
export const INVOICE_QUANTITY_MESSAGE = 'Въведи количество с до 4 знака след запетаята';
export const INVOICE_UNIT_PRICE_MESSAGE = 'Въведи цена с до 4 знака след запетаята';
export const TAX_EVENT_AFTER_ISSUE_MESSAGE =
  'Датата на данъчното събитие не може да е след датата на издаване. При аванс въведи датата на плащането.';
export const DUE_BEFORE_ISSUE_MESSAGE = 'Срокът за плащане не може да е преди датата на издаване';
export const INVOICE_NOTE_TOO_LONG_MESSAGE = `Бележката е до ${INVOICE_NOTE_MAX_LENGTH} знака`;
export const INVOICE_DESCRIPTION_TOO_LONG_MESSAGE = `Описанието е до ${INVOICE_LINE_DESCRIPTION_MAX_LENGTH} знака`;
export const INVOICE_NOT_FOUND_MESSAGE = 'Няма такава фактура';
export const NOT_ISSUED_MESSAGE = 'Документът не е издаден';
export const INVOICE_VERSION_CONFLICT_MESSAGE = 'Фактурата е променена от друг. Виж текущите данни и опитай пак.';
// The field errors of a record the invoice points to: one the company does not have, or one it may not use.
export const NO_SUCH_COUNTERPARTY_MESSAGE = 'Няма такъв контрагент';
export const NO_SUCH_BANK_ACCOUNT_MESSAGE = 'Няма такава банкова сметка';
export const NO_SUCH_PRODUCT_MESSAGE = 'Няма такъв активен продукт';
export const VAT_TREATMENT_NOT_ALLOWED_MESSAGE = 'Това ДДС третиране не е за фактура на тази дата';

// What stops „Издай“ in the VAT of a line, under the VAT of that line, with the title of its treatment: an
// intra-community supply or a reverse charge to a counterparty without a VAT number (the codes VAT_NUMBER_REQUIRED and
// NOT_FOR_COUNTERPARTY of a field error).
export function vatNumberRequiredMessage(treatmentTitle: string): string {
  return `„${treatmentTitle}“ иска ДДС номер на контрагента, а той няма. Въведи го в контрагента или избери друго ДДС.`;
}
export function treatmentNotForCounterpartyMessage(treatmentTitle: string): string {
  return `„${treatmentTitle}“ не е за този вид контрагент. Избери друго ДДС.`;
}
export const DATE_IN_FUTURE_MESSAGE = 'Датата не може да е в бъдещето';

/** "2026-11-30" as a message and a printed document show it: "30.11.2026". */
export function bgDate(date: string): string {
  const [year = '', month = '', day = ''] = date.split('-');
  return `${day}.${month}.${year}`;
}

// 409 ALREADY_ISSUED: "Фактурата вече е издадена с № 0000000152".
export function alreadyIssuedMessage(number: string): string {
  return `Фактурата вече е издадена с № ${number}`;
}

// The warning LATE_INVOICE.
export function lateInvoiceMessage(days: number): string {
  return `Фактурата се издава ${days} дни след данъчното събитие; срокът е 5 дни (чл. 113, ал. 4 ЗДДС)`;
}

// The data of a side of an invoice (ЗДДС чл. 114, ал. 1, т. 4, 5, 7 and 8), each with its word in a message.
export const INVOICE_PARTY_FIELD_WORDS = {
  name: 'име',
  eik: 'ЕИК',
  street: 'улица',
  city: 'град',
  postalCode: 'пощенски код',
  country: 'държава',
  vatNumber: 'ДДС номер',
} as const;
export type InvoicePartyField = keyof typeof INVOICE_PARTY_FIELD_WORDS;
const INVOICE_PARTY_FIELDS = Object.keys(INVOICE_PARTY_FIELD_WORDS) as [InvoicePartyField, ...InvoicePartyField[]];

function wordsOf(fields: readonly InvoicePartyField[]): string {
  return fields.map((field) => INVOICE_PARTY_FIELD_WORDS[field]).join(', ');
}

// 422 COUNTERPARTY_DATA_MISSING: "На контрагента липсват данни за фактура: улица, град".
export function counterpartyDataMissingMessage(fields: readonly InvoicePartyField[]): string {
  return `На контрагента липсват данни за фактура: ${wordsOf(fields)}`;
}

// 422 ISSUER_DATA_MISSING: "На фирмата липсват данни за фактура: град, пощенски код".
export function issuerDataMissingMessage(fields: readonly InvoicePartyField[]): string {
  return `На фирмата липсват данни за фактура: ${wordsOf(fields)}`;
}

// The `details` of 422 COUNTERPARTY_DATA_MISSING and ISSUER_DATA_MISSING: which fields, and of which counterparty.
export const partyDataMissingDetailsSchema = z.object({
  missingFields: z.array(z.enum(INVOICE_PARTY_FIELDS)).min(1),
  counterpartyId: uuidSchema.optional(),
});
export type PartyDataMissingDetails = z.infer<typeof partyDataMissingDetailsSchema>;

/** The address of a side on one line: "ул. Тестова 5, 1000 София"; null when it has neither a street nor a city. */
export function invoiceAddressOf(parts: {
  street: string | null;
  streetNumber: string | null;
  postalCode: string | null;
  city: string | null;
}): string | null {
  const join = (values: readonly (string | null)[]): string =>
    values
      .map((value) => (value ?? '').trim())
      .filter((value) => value !== '')
      .join(' ');
  const address = [join([parts.street, parts.streetNumber]), join([parts.postalCode, parts.city])].filter((part) => part !== '');
  return address.length === 0 ? null : address.join(', ');
}

const UNIT_CODES: readonly UnitCode[] = UNITS.map((u) => u.code);

// A quantity and the price of a unit: text with a decimal point, up to 4 decimals, not negative (numeric(18,4)
// in the database). A number is refused.
const quantityInputSchema = z.string({ error: INVOICE_QUANTITY_MESSAGE }).regex(/^\d{1,14}(\.\d{1,4})?$/, INVOICE_QUANTITY_MESSAGE);
const unitPriceInputSchema = z.string({ error: INVOICE_UNIT_PRICE_MESSAGE }).regex(/^\d{1,14}(\.\d{1,4})?$/, INVOICE_UNIT_PRICE_MESSAGE);

// A line as it is sent. The description and the unit start as the ones of the product and are changed on the line.
export const issuedInvoiceLineInputSchema = z.object({
  productId: uuidSchema.nullable(),
  description: z.string().max(INVOICE_LINE_DESCRIPTION_MAX_LENGTH, INVOICE_DESCRIPTION_TOO_LONG_MESSAGE),
  unitCode: z.enum(UNIT_CODES),
  quantity: quantityInputSchema,
  unitPrice: unitPriceInputSchema,
  vatTreatmentId: uuidSchema,
});
export type IssuedInvoiceLineInput = z.infer<typeof issuedInvoiceLineInputSchema>;

const invoiceFields = {
  counterpartyId: uuidSchema.nullable(),
  issueDate: localDateSchema,
  taxEventDate: localDateSchema,
  dueDate: localDateSchema.nullable(),
  currency: z.literal(INVOICE_CURRENCY),
  bankAccountId: uuidSchema.nullable(),
  note: z.string().max(INVOICE_NOTE_MAX_LENGTH, INVOICE_NOTE_TOO_LONG_MESSAGE).nullable(),
  lines: z.array(issuedInvoiceLineInputSchema).max(MAX_DOCUMENT_LINES),
  // The number of the draft (ADR-0001). Null or left out: a new draft takes the largest number of its sequence plus
  // one, a saved one keeps its number. Whether a written number may be taken is the rule of packages/domain
  // (numbering): one that is not ten digits, is of another document or is out of the order of the dates is refused on
  // this field.
  number: z.string().nullable().default(null),
};

// The tax event is not after the issue (an advance payment is its own tax event), the payment term not before it.
function refuseWrongDates(invoice: { issueDate: string; taxEventDate: string; dueDate: string | null }, ctx: z.RefinementCtx): void {
  if (invoice.taxEventDate > invoice.issueDate) {
    ctx.addIssue({ code: 'custom', path: ['taxEventDate'], message: TAX_EVENT_AFTER_ISSUE_MESSAGE, input: invoice.taxEventDate });
  }
  if (invoice.dueDate !== null && invoice.dueDate < invoice.issueDate) {
    ctx.addIssue({ code: 'custom', path: ['dueDate'], message: DUE_BEFORE_ISSUE_MESSAGE, input: invoice.dueDate });
  }
}

// The body of POST /issued-invoices: a draft, saved as it is: it may have no counterparty, no lines, a quantity 0.
export const saveIssuedInvoiceSchema = z.object(invoiceFields).superRefine(refuseWrongDates);
export type SaveIssuedInvoice = z.infer<typeof saveIssuedInvoiceSchema>;

// The body of POST /issued-invoices/preview: the draft as it is typed, and the saved draft it is typed in (null for a
// new one), so its own number is not counted against it.
export const previewIssuedInvoiceSchema = z.object({ ...invoiceFields, invoiceId: uuidSchema.nullable().default(null) }).superRefine(refuseWrongDates);
export type PreviewIssuedInvoice = z.infer<typeof previewIssuedInvoiceSchema>;

// The body of PATCH /issued-invoices/{invoiceId}: the whole draft with the `version` the client read.
export const updateIssuedInvoiceSchema = z.object({ ...invoiceFields, version: versionSchema }).superRefine(refuseWrongDates);
export type UpdateIssuedInvoice = z.infer<typeof updateIssuedInvoiceSchema>;

// What a draft needs to be issued: a counterparty, at least one line, and on every line a description and a
// quantity above 0. The api checks the saved draft with it at „Издай“, and the form before it asks.
export const issuableInvoiceSchema = z
  .object({
    ...invoiceFields,
    lines: z
      .array(
        issuedInvoiceLineInputSchema.extend({
          description: z
            .string()
            .max(INVOICE_LINE_DESCRIPTION_MAX_LENGTH, INVOICE_DESCRIPTION_TOO_LONG_MESSAGE)
            .refine((value) => value.trim() !== '', REQUIRED_FIELD_MESSAGE),
          quantity: quantityInputSchema.refine((value) => /[1-9]/.test(value), QUANTITY_POSITIVE_MESSAGE),
        }),
      )
      .min(1, ADD_A_LINE_MESSAGE)
      .max(MAX_DOCUMENT_LINES),
  })
  .superRefine((invoice, ctx) => {
    // With its own code, so the answer keeps this text and not the „Задължително поле“ of an empty field.
    if (invoice.counterpartyId === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['counterpartyId'],
        message: CHOOSE_COUNTERPARTY_MESSAGE,
        params: { code: 'REQUIRED' },
        input: invoice.counterpartyId,
      });
    }
    refuseWrongDates(invoice, ctx);
  });

// The body of POST /issued-invoices/{invoiceId}/issue: the version of the draft the user saw.
export const issueInvoiceSchema = z.object({ version: versionSchema });
export type IssueInvoice = z.infer<typeof issueInvoiceSchema>;

// The sums of the invoice, of a line and of a VAT treatment, in euro cents (the api makes them, never the web). A line
// has its value without VAT only: the VAT is worked out once for each treatment, from the sum of the values of its
// lines (ADR-0006), so the base and the VAT are of the treatment.
const totalsSchema = z.object({ netCents: centsSchema, vatCents: centsSchema, grossCents: centsSchema });
const lineSumsSchema = z.object({ netCents: centsSchema });
export const invoiceVatRowSchema = z.object({
  vatTreatmentId: uuidSchema,
  title: z.string().min(1),
  vatRateBp: vatRateBpSchema.nullable(),
  // The ground printed on the document for a supply without VAT; null for a taxed one.
  legalBasis: z.string().min(1).nullable(),
  netCents: centsSchema,
  vatCents: centsSchema,
});
export type InvoiceVatRow = z.infer<typeof invoiceVatRowSchema>;

// What the user is told and may still go on: the invoice is issued late; its number fills a gap of the sequence.
export const INVOICE_WARNING_CODES = ['LATE_INVOICE', 'NUMBER_FILLS_GAP'] as const;
export const invoiceWarningSchema = z.object({ code: z.enum(INVOICE_WARNING_CODES), message: z.string().min(1) });
export type InvoiceWarning = z.infer<typeof invoiceWarningSchema>;

// The answer of the preview: the value of each line in the order they were sent, the totals, a row per VAT
// treatment and the warnings.
export const invoicePreviewSchema = totalsSchema.extend({
  lines: z.array(lineSumsSchema),
  vatBreakdown: z.array(invoiceVatRowSchema),
  warnings: z.array(invoiceWarningSchema),
});
export type InvoicePreview = z.infer<typeof invoicePreviewSchema>;

// A side of the invoice: the counterparty or the company. Of a draft it is the data as it is now; of an issued invoice
// the snapshot taken at „Издай“.
export const invoicePartySchema = z.object({
  name: z.string(),
  eik: z.string().nullable(),
  vatNumber: z.string().nullable(),
  address: z.string().nullable(),
  country: z.string().nullable(),
});
export type InvoiceParty = z.infer<typeof invoicePartySchema>;

// The company with the bank account the invoice is paid to; both null without an account.
export const invoiceIssuerSchema = invoicePartySchema.extend({ iban: z.string().nullable(), bankName: z.string().nullable() });
export type InvoiceIssuer = z.infer<typeof invoiceIssuerSchema>;

export const issuedInvoiceLineSchema = issuedInvoiceLineInputSchema.extend({
  vatRateBp: vatRateBpSchema.nullable(),
  netCents: centsSchema,
});
export type IssuedInvoiceLine = z.infer<typeof issuedInvoiceLineSchema>;

// An invoice in an answer.
export const issuedInvoiceSchema = z.object({
  id: uuidSchema,
  status: z.enum(ISSUED_DOCUMENT_STATUSES),
  number: sequenceNumberSchema,
  // The draft is the first document of an empty sequence, still at the first number: a company that issued in another
  // program changes it to its next number. False for every other document.
  startsSequence: z.boolean(),
  counterpartyId: uuidSchema.nullable(),
  counterparty: invoicePartySchema.nullable(),
  issuer: invoiceIssuerSchema,
  issueDate: localDateSchema,
  taxEventDate: localDateSchema,
  dueDate: localDateSchema.nullable(),
  currency: z.literal(INVOICE_CURRENCY),
  bankAccountId: uuidSchema.nullable(),
  note: z.string().nullable(),
  lines: z.array(issuedInvoiceLineSchema).max(MAX_DOCUMENT_LINES),
  totals: totalsSchema,
  vatBreakdown: z.array(invoiceVatRowSchema),
  warnings: z.array(invoiceWarningSchema),
  // The VAT month, the moment and the user of „Издай“; null for a draft.
  vatPeriod: periodSchema.nullable(),
  issuedAt: momentSchema.nullable(),
  issuedBy: userRefSchema.nullable(),
  version: versionSchema,
});
export type IssuedInvoice = z.infer<typeof issuedInvoiceSchema>;

// A row of the list „Продажби“.
export const issuedInvoiceListItemSchema = z.object({
  id: uuidSchema,
  status: z.enum(ISSUED_DOCUMENT_STATUSES),
  number: sequenceNumberSchema,
  issueDate: localDateSchema,
  counterpartyName: z.string().nullable(),
  counterpartyVatNumber: z.string().nullable(),
  netCents: centsSchema,
  vatCents: centsSchema,
  grossCents: centsSchema,
});
export type IssuedInvoiceListItem = z.infer<typeof issuedInvoiceListItemSchema>;

// The query of the list: by status, by a text in the number or in the name of the counterparty, by the date of issue
// from and to. Pages of 100: the drafts first, the newest first, then the issued ones by number, the largest first.
// `totals` are the sums of the issued invoices of the whole filter („Общо“).
export const issuedInvoicesQuerySchema = listQuerySchema.extend({
  status: z.enum(ISSUED_DOCUMENT_STATUSES).optional(),
  q: z.string().trim().max(200).optional(),
  from: localDateSchema.optional(),
  to: localDateSchema.optional(),
});
export type IssuedInvoicesQuery = z.infer<typeof issuedInvoicesQuerySchema>;

export const issuedInvoiceParamsSchema = companyParamsSchema.extend({ invoiceId: uuidSchema });

// The PDF of an issued invoice, made at the click from the snapshots of the invoice: the name of the
// file and its bytes in base64, so the answer is JSON like every other one of the contract.
export const issuedInvoicePdfSchema = z.object({
  fileName: z.string().regex(/^faktura-\d{10}\.pdf$/),
  contentBase64: z.base64(),
});
export type IssuedInvoicePdf = z.infer<typeof issuedInvoicePdfSchema>;

const INVOICES = '/companies/{companyId}/issued-invoices';

export const listIssuedInvoices = {
  name: 'listIssuedInvoices',
  method: 'GET',
  path: INVOICES,
  module: 'invoicing',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  query: issuedInvoicesQuerySchema,
  response: listWithTotalsOf(issuedInvoiceListItemSchema, amountTotalsSchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

export const createIssuedInvoice = {
  name: 'createIssuedInvoice',
  method: 'POST',
  path: INVOICES,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: true,
  params: companyParamsSchema,
  body: saveIssuedInvoiceSchema,
  response: issuedInvoiceSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', ...IDEMPOTENCY_ERRORS],
} as const satisfies ApiRoute;

// Before the route of one invoice, so a router that matches in order does not read "preview" as an id.
export const previewIssuedInvoice = {
  name: 'previewIssuedInvoice',
  method: 'POST',
  path: `${INVOICES}/preview`,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: false,
  params: companyParamsSchema,
  body: previewIssuedInvoiceSchema,
  response: invoicePreviewSchema,
  status: 200,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

export const getIssuedInvoice = {
  name: 'getIssuedInvoice',
  method: 'GET',
  path: `${INVOICES}/{invoiceId}`,
  module: 'invoicing',
  access: 'read',
  idempotencyKey: false,
  params: issuedInvoiceParamsSchema,
  response: issuedInvoiceSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND'],
} as const satisfies ApiRoute;

export const updateIssuedInvoice = {
  name: 'updateIssuedInvoice',
  method: 'PATCH',
  path: `${INVOICES}/{invoiceId}`,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: false,
  params: issuedInvoiceParamsSchema,
  body: updateIssuedInvoiceSchema,
  response: issuedInvoiceSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'VERSION_CONFLICT', 'ALREADY_ISSUED'],
} as const satisfies ApiRoute;

export const issueInvoice = {
  name: 'issueInvoice',
  method: 'POST',
  path: `${INVOICES}/{invoiceId}/issue`,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: true,
  params: issuedInvoiceParamsSchema,
  body: issueInvoiceSchema,
  response: issuedInvoiceSchema,
  status: 200,
  errors: [
    'VALIDATION_FAILED',
    'FORBIDDEN',
    'NOT_FOUND',
    'VERSION_CONFLICT',
    ...IDEMPOTENCY_ERRORS,
    'ALREADY_ISSUED',
    'INVOICE_DATE_OUT_OF_ORDER',
    'COUNTERPARTY_DATA_MISSING',
    'ISSUER_DATA_MISSING',
  ],
} as const satisfies ApiRoute;

export const getIssuedInvoicePdf = {
  name: 'getIssuedInvoicePdf',
  method: 'GET',
  path: `${INVOICES}/{invoiceId}/pdf`,
  module: 'invoicing',
  access: 'read',
  idempotencyKey: false,
  params: issuedInvoiceParamsSchema,
  response: issuedInvoicePdfSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'NOT_ISSUED'],
} as const satisfies ApiRoute;
