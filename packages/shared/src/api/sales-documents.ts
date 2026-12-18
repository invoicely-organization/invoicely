import { z } from 'zod';
import {
  CURRENCIES,
  DOCUMENT_KINDS,
  ISSUED_DOCUMENT_STATUSES,
  PAYMENT_METHODS,
  RATE_BASES,
  SALES_DOCUMENT_KIND_FILTERS,
  SALES_DOCUMENT_STATES,
  SALES_DOCUMENT_STATE_FILTERS,
  UNITS,
  type UnitCode,
} from '../enums.ts';
import { COUNTERPARTY_TYPES } from './counterparties.ts';
import { FREE_LEGAL_BASIS_MAX_LENGTH } from './reference.ts';
import { IDEMPOTENCY_ERRORS } from './errors.ts';
import {
  centsSchema,
  companyParamsSchema,
  fxRateSchema,
  listQuerySchema,
  localDateSchema,
  momentSchema,
  nextCursorSchema,
  periodSchema,
  sequenceNumberSchema,
  userRefSchema,
  uuidSchema,
  vatRateBpSchema,
  versionSchema,
} from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The sales documents of a company: the register „Фактури за продажба“ and one document from its draft to „Издай“. A
// draft has its number from the start (ADR-0001) and is saved as it is; „Издай“ keeps that number and gives the
// document the snapshots of the two sides and a PDF, and after that it is not changed. Every decision is the rule of
// packages/domain (document, numbering, register); the web only shows what the api answers. The rows are `documents`
// and `document_lines` of module documents. A document is in euro or in a currency the ECB publishes a rate for
// (CURRENCIES); its sums are kept in its currency and in euro, by the rate for the date of its tax event, a note by the
// rate of its invoice (ADR-0006).

export const SALES_DOCUMENT_NOT_FOUND_MESSAGE = 'Няма такъв документ';
export const INVOICE_NOTE_MAX_LENGTH = 500;
export const DOCUMENT_REASON_MAX_LENGTH = 500;
export const ORDER_REFERENCE_MAX_LENGTH = 100;
export const INVOICE_LINE_DESCRIPTION_MAX_LENGTH = 300;
export const MAX_DOCUMENT_LINES = 200;

// The texts of the errors and of the warning.
export const INVOICE_CURRENCY_MESSAGE = 'Избери валута от списъка';
export const ADD_A_LINE_MESSAGE = 'Добави поне един ред';
export const INVOICE_QUANTITY_MESSAGE = 'Въведи количество с до 4 знака след запетаята';
export const INVOICE_UNIT_PRICE_MESSAGE = 'Въведи цена с до 4 знака след запетаята';
export const TAX_EVENT_AFTER_ISSUE_MESSAGE =
  'Датата на данъчното събитие не може да е след датата на издаване. При аванс въведи датата на плащането.';
export const DUE_BEFORE_ISSUE_MESSAGE = 'Срокът за плащане не може да е преди датата на издаване';
export const INVOICE_NOTE_TOO_LONG_MESSAGE = `Бележката е до ${INVOICE_NOTE_MAX_LENGTH} знака`;
export const ORDER_REFERENCE_TOO_LONG_MESSAGE = `Номерът на поръчката е до ${ORDER_REFERENCE_MAX_LENGTH} знака`;
export const INVOICE_DESCRIPTION_TOO_LONG_MESSAGE = `Описанието е до ${INVOICE_LINE_DESCRIPTION_MAX_LENGTH} знака`;
export const FREE_LEGAL_BASIS_TOO_LONG_MESSAGE = `Основанието за неначисляване на ДДС е до ${FREE_LEGAL_BASIS_MAX_LENGTH} знака`;
export const NOTE_REASON_TOO_LONG_MESSAGE = `Основанието е до ${DOCUMENT_REASON_MAX_LENGTH} знака`;
export const VOID_REASON_REQUIRED_MESSAGE = 'Напиши причината за анулирането';
export const VOID_REASON_TOO_LONG_MESSAGE = `Причината е до ${DOCUMENT_REASON_MAX_LENGTH} знака`;
export const NOT_ISSUED_MESSAGE = 'Документът не е издаден';
// Why a document has no UBL file (422 NO_UBL, and 422 DOCUMENT_VOID for a void one): the rule is `ublOf` of packages/domain.
export const DOCUMENT_VOID_MESSAGE = 'Документът е анулиран';
export const NO_UBL_FOR_PROFORMA_MESSAGE = 'Проформата няма UBL файл';
export const NO_UBL_FOR_MIXED_NOT_SUBJECT_MESSAGE =
  'За този документ не може да се направи UBL файл: стандартът за е-фактура EN 16931 не допуска в един документ ред извън обхвата на ДДС (категория O) заедно с ред с друга ставка или основание (правила BR-O-11 и BR-O-12).';
export const NO_UBL_WITHOUT_CATEGORY_MESSAGE = 'За този документ не може да се направи UBL файл: издаден е, преди редовете да пазят категорията на ДДС за е-фактура.';
export const NO_UBL_WITHOUT_COUNTRY_MESSAGE = 'За този документ не може да се направи UBL файл: в него липсва държавата на фирмата или на контрагента.';
export const SALES_DOCUMENT_VERSION_CONFLICT_MESSAGE = 'Документът е променен от друг. Виж текущите данни и опитай пак.';
// The field errors of a record the draft points to: one the company does not have, or one it may not use.
export const NO_SUCH_COUNTERPARTY_MESSAGE = 'Няма такъв контрагент';
export const NO_SUCH_BANK_ACCOUNT_MESSAGE = 'Няма такава банкова сметка';
export const NO_SUCH_PRODUCT_MESSAGE = 'Няма такъв активен продукт';
// Which VAT a document may carry goes by its date and by the VAT registration of the company on it (ЗДДС чл. 113, ал. 9).
export const VAT_TREATMENT_NOT_ALLOWED_MESSAGE = 'Това ДДС не важи за фирмата на тази дата (по датата и по регистрацията ѝ по ДДС). Избери друго';

/** "2026-11-30" as a message and a printed document show it: "30.11.2026". */
export function bgDate(date: string): string {
  const [year = '', month = '', day = ''] = date.split('-');
  return `${day}.${month}.${year}`;
}

// 409 ALREADY_ISSUED: "Документът вече е издаден с № 0000000152".
export function alreadyIssuedMessage(number: string): string {
  return `Документът вече е издаден с № ${number}`;
}

// 422 NOT_READY_TO_ISSUE: „Издай“ of a draft with something remaining; `details.problems` says what.
export const NOT_READY_TO_ISSUE_MESSAGE = 'Документът още не може да се издаде';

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

function wordsOf(fields: readonly InvoicePartyField[]): string {
  return fields.map((field) => INVOICE_PARTY_FIELD_WORDS[field]).join(', ');
}

// What remains before „Издай“: "На контрагента липсват данни за документа: улица, град".
export function counterpartyDataMissingMessage(fields: readonly InvoicePartyField[]): string {
  return `На контрагента липсват данни за документа: ${wordsOf(fields)}`;
}

// What remains before „Издай“: "На фирмата липсват данни за документа: град, пощенски код".
export function issuerDataMissingMessage(fields: readonly InvoicePartyField[]): string {
  return `На фирмата липсват данни за документа: ${wordsOf(fields)}`;
}

// What remains before „Издай“ of a company with a VAT number and without the date of its registration (ЗДДС чл. 94,
// ал. 2): until the date is there, it is not registered for Invoicely and its documents are without VAT.
export const ISSUER_VAT_DATE_MISSING_MESSAGE =
  'Фирмата има ДДС номер, но няма дата „ДДС регистрация от“, затова документът е без ДДС. Попълни датата от акта за регистрация във „Фирмата → Данни“';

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

// A line as it is sent. The description and the unit start as the ones of the product and are changed on the line. A
// line is saved as it is: without a description, with a quantity of 0, without a price (null) yet.
export const salesDocumentLineInputSchema = z.object({
  productId: uuidSchema.nullable(),
  description: z.string().max(INVOICE_LINE_DESCRIPTION_MAX_LENGTH, INVOICE_DESCRIPTION_TOO_LONG_MESSAGE),
  unitCode: z.enum(UNIT_CODES),
  quantity: quantityInputSchema,
  unitPrice: unitPriceInputSchema.nullable(),
  vatTreatmentId: uuidSchema,
  // „Запази като продукт при издаване“: a line typed with no product becomes a product at „Издай“ unless this is false.
  saveAsProduct: z.boolean().default(true),
});
export type SalesDocumentLineInput = z.infer<typeof salesDocumentLineInputSchema>;

// The kinds a new draft is made of with nothing before it. A note is made from its invoice (`createSalesNote`).
export const NEW_SALES_DOCUMENT_KINDS = ['invoice', 'proforma'] as const;
export const SALES_NOTE_KINDS = ['credit_note', 'debit_note'] as const;

// The body of POST /sales-documents: „Фактура“ and „Проформа“ make the draft at once; what it starts with (its number, today's date,
// the due date, one empty line) is the rule of packages/domain (document).
export const createSalesDocumentSchema = z.strictObject({ kind: z.enum(NEW_SALES_DOCUMENT_KINDS) });
export type CreateSalesDocument = z.infer<typeof createSalesDocumentSchema>;

// The body of PATCH /sales-documents/{documentId}: the whole draft as it is typed, with the `version` the client read.
// A draft is saved as it is: it may have no counterparty, no lines, dates out of order; what stops „Издай“ comes back
// in `problems`. A counterparty other than the saved one moves the VAT of the lines (the answer has them, and names
// the written ones in `vatChanges`).
export const updateSalesDocumentSchema = z.object({
  counterpartyId: uuidSchema.nullable(),
  issueDate: localDateSchema,
  taxEventDate: localDateSchema,
  dueDate: localDateSchema.nullable(),
  // The currency of the sums of the document: the euro, or one the ECB publishes a rate for. No lev.
  currency: z.enum(CURRENCIES, { error: INVOICE_CURRENCY_MESSAGE }),
  paymentMethod: z.enum(PAYMENT_METHODS),
  // The number of the order of the client; it is printed on the document and goes into the e-invoice.
  orderReference: z.string().max(ORDER_REFERENCE_MAX_LENGTH, ORDER_REFERENCE_TOO_LONG_MESSAGE).nullable(),
  bankAccountId: uuidSchema.nullable(),
  note: z.string().max(INVOICE_NOTE_MAX_LENGTH, INVOICE_NOTE_TOO_LONG_MESSAGE).nullable(),
  // Of a note: why it is issued; a note is not issued without it. An invoice and a proforma keep none.
  reason: z.string().max(DOCUMENT_REASON_MAX_LENGTH, NOTE_REASON_TOO_LONG_MESSAGE).nullable().default(null),
  // The basis for not charging VAT the person wrote („Друго основание…“, ЗДДС чл. 114, ал. 1, т. 12): printed for the
  // lines whose treatment has `freeBasis`. Kept only while a line has such a treatment; left out sends none.
  freeLegalBasis: z.string().max(FREE_LEGAL_BASIS_MAX_LENGTH, FREE_LEGAL_BASIS_TOO_LONG_MESSAGE).nullable().default(null),
  // Of a note to an invoice in another currency: which rate turns its sums into euro, the one of its invoice or the
  // one for the date of its own tax event („за датата на известието“). Left out keeps the one the draft has. Every
  // other document is by the date of its tax event, whatever is sent.
  rateBasis: z.enum(RATE_BASES).optional(),
  lines: z.array(salesDocumentLineInputSchema).max(MAX_DOCUMENT_LINES),
  // The number of the draft (ADR-0001). Null or left out keeps it. Whether another number may be taken is the rule of
  // packages/domain (numbering): one that is not ten digits, is of another document or is out of the order of the
  // dates is refused on this field. One that fills a gap is not taken at once: the answer keeps the number the draft
  // had and carries the warning NUMBER_FILLS_GAP, and the same change sent again with `fillGap` takes it.
  number: z.string().nullable().default(null),
  // The person saw the warning that `number` fills a gap of the sequence and takes the number.
  fillGap: z.boolean().default(false),
  version: versionSchema,
});
export type UpdateSalesDocument = z.infer<typeof updateSalesDocumentSchema>;

// The body of POST /sales-documents/{documentId}/issue: the version of the draft the user saw.
export const issueSalesDocumentSchema = z.object({ version: versionSchema });
export type IssueSalesDocument = z.infer<typeof issueSalesDocumentSchema>;

// The body of POST /sales-documents/{documentId}/void: „Анулирай“ asks why. The number stays taken for good and the
// document stays in the register.
export const voidSalesDocumentSchema = z.object({
  reason: z.string({ error: VOID_REASON_REQUIRED_MESSAGE }).trim().min(1, VOID_REASON_REQUIRED_MESSAGE).max(DOCUMENT_REASON_MAX_LENGTH, VOID_REASON_TOO_LONG_MESSAGE),
});
export type VoidSalesDocument = z.infer<typeof voidSalesDocumentSchema>;

// The body of POST /sales-documents/{documentId}/notes: „КИ“ or „ДИ“ of an issued invoice.
export const createSalesNoteSchema = z.strictObject({ kind: z.enum(SALES_NOTE_KINDS) });
export type CreateSalesNote = z.infer<typeof createSalesNoteSchema>;

// The sums of the document, of a line and of a VAT treatment, in cents of the currency of the document (the api makes
// them, never the web). A line
// has its value without VAT only: the VAT is worked out once for each treatment, from the sum of the values of its
// lines (ADR-0006), so the base and the VAT are of the treatment.
const totalsSchema = z.object({ netCents: centsSchema, vatCents: centsSchema, grossCents: centsSchema });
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

// The sums of a document in another currency in euro, by the last rate the ECB published on the date of the tax event
// or before it (ЗДДС чл. 26, ал. 6): `rate` is units of the currency for one euro, `rateDate` the day it is of. The
// base and the VAT of each VAT treatment are turned into euro by themselves, and these are their sums. An issued
// document keeps the rate it was issued with; a draft shows the rate of the moment of the answer. A note takes the
// rate its invoice was issued with, unless the person chose the one for the date of the note (`rateBasis`).
export const salesDocumentEuroSchema = totalsSchema.extend({ rate: fxRateSchema, rateDate: localDateSchema });
export type SalesDocumentEuro = z.infer<typeof salesDocumentEuroSchema>;

// A rate and the day it is of.
export const salesDocumentRateSchema = z.object({ rate: fxRateSchema, rateDate: localDateSchema });
export type SalesDocumentRate = z.infer<typeof salesDocumentRateSchema>;

// What the user is told and may still go on: the invoice is issued late; the number just sent for the draft fills a
// gap of the sequence and waits to be confirmed (only in the answer of the change that sent it without `fillGap`).
export const INVOICE_WARNING_CODES = ['LATE_INVOICE', 'NUMBER_FILLS_GAP'] as const;
export const invoiceWarningSchema = z.object({ code: z.enum(INVOICE_WARNING_CODES), message: z.string().min(1) });
export type InvoiceWarning = z.infer<typeof invoiceWarningSchema>;

// A written line whose VAT the change just made moved, because the VAT sent with it is not for the new counterparty
// (the rule of packages/domain, document): its place from 0, the treatment sent and the one the line carries now. The
// sums of the document changed with it, so the form tells the person.
const vatChangeSideSchema = z.object({ vatTreatmentId: uuidSchema, title: z.string().min(1) });
export const salesDocumentVatChangeSchema = z.object({ line: z.number().int().min(0), from: vatChangeSideSchema, to: vatChangeSideSchema });
export type SalesDocumentVatChange = z.infer<typeof salesDocumentVatChangeSchema>;

// What stops a draft from being issued („Остава: …“), by the rule of packages/domain (document): the field it belongs
// to (counterparty, issuer, number, issueDate, taxEventDate, dueDate, currency, lines, or line-<place from 0>) and the
// text.
export const salesDocumentProblemSchema = z.object({ field: z.string().min(1), text: z.string().min(1) });
export type SalesDocumentProblem = z.infer<typeof salesDocumentProblemSchema>;

// The `details` of 422 NOT_READY_TO_ISSUE.
export const notReadyToIssueDetailsSchema = z.object({ problems: z.array(salesDocumentProblemSchema).min(1) });

// A side of the document: the counterparty or the company. Of a draft it is the data as it is now; of an issued
// document the snapshot taken at „Издай“.
export const invoicePartySchema = z.object({
  name: z.string(),
  eik: z.string().nullable(),
  vatNumber: z.string().nullable(),
  address: z.string().nullable(),
  country: z.string().nullable(),
});
export type InvoiceParty = z.infer<typeof invoicePartySchema>;

// The company with the bank account the document is paid to; both null without an account.
export const invoiceIssuerSchema = invoicePartySchema.extend({ iban: z.string().nullable(), bankName: z.string().nullable() });
export type InvoiceIssuer = z.infer<typeof invoiceIssuerSchema>;

export const salesDocumentLineSchema = salesDocumentLineInputSchema.extend({
  saveAsProduct: z.boolean(),
  vatRateBp: vatRateBpSchema.nullable(),
  netCents: centsSchema,
});
export type SalesDocumentLine = z.infer<typeof salesDocumentLineSchema>;

// Another sales document a document is tied to, as the panel names and opens it.
export const salesDocumentLinkSchema = z.object({
  id: uuidSchema,
  kind: z.enum(DOCUMENT_KINDS),
  number: sequenceNumberSchema,
  issueDate: localDateSchema,
  state: z.enum(SALES_DOCUMENT_STATES),
});
export type SalesDocumentLink = z.infer<typeof salesDocumentLinkSchema>;

// How a document of „Свързани“ is tied to the one read: it is a note to it, an invoice by it (a proforma), or the
// document made in its place (a void one).
export const SALES_DOCUMENT_RELATIONS = ['corrects', 'basedOn', 'replaces'] as const;

// A sales document in an answer.
export const salesDocumentSchema = z.object({
  id: uuidSchema,
  kind: z.enum(DOCUMENT_KINDS),
  status: z.enum(ISSUED_DOCUMENT_STATUSES),
  // What the register says about it on the day of the answer: the status, and for an issued one the payment.
  state: z.enum(SALES_DOCUMENT_STATES),
  number: sequenceNumberSchema,
  // The draft is the first document of an empty sequence, still at the first number: a company that issued in another
  // program changes it to its next number. False for every other document.
  startsSequence: z.boolean(),
  counterpartyId: uuidSchema.nullable(),
  counterparty: invoicePartySchema.nullable(),
  // The kind of the counterparty: the VAT a line may carry follows it. Null without a counterparty.
  counterpartyType: z.enum(COUNTERPARTY_TYPES).nullable(),
  issuer: invoiceIssuerSchema,
  issueDate: localDateSchema,
  taxEventDate: localDateSchema,
  dueDate: localDateSchema.nullable(),
  // The day the document was marked paid; null for an unpaid one.
  paidOn: localDateSchema.nullable(),
  // Why a void document is void; null for every other one.
  voidReason: z.string().nullable(),
  // The day in Sofia and the user of „Анулирай“ or „Анулирай номера“; null for a document that is not void.
  voidedOn: localDateSchema.nullable(),
  voidedBy: userRefSchema.nullable(),
  // A void invoice that fills a gap of the sequence: nothing was issued with its number, so no document is made in its
  // place.
  fillsGap: z.boolean(),
  // Of a note: why it is issued. Null for an invoice and a proforma.
  reason: z.string().nullable(),
  // What the document points to: the invoice of a note, the proforma of an invoice made by one, the void document it
  // was made in the place of.
  corrects: salesDocumentLinkSchema.nullable(),
  basedOn: salesDocumentLinkSchema.nullable(),
  replaces: salesDocumentLinkSchema.nullable(),
  // „Свързани“: the documents that point to this one, the oldest first.
  related: z.array(salesDocumentLinkSchema.extend({ relation: z.enum(SALES_DOCUMENT_RELATIONS) })),
  // „Нов документ на негово място“ is offered: a void document that fills no gap and has no document made in its
  // place that stands (a draft or an issued one; it is among `related`).
  replaceable: z.boolean(),
  // Of an issued invoice: what its issued credit notes took and what is left of it with its debit notes (ЗДДС чл. 115).
  // Of an issued proforma: what its issued invoices in its currency carry and what is left of it. With the VAT, in the
  // currency of the document. Null for every other document.
  balance: z.object({ doneCents: z.number().int(), remainingCents: z.number().int() }).nullable(),
  // The date the VAT a line may carry is for: the tax event of the document, and of a note the one of its invoice (a
  // note changes the base of the supply of its invoice, ЗДДС чл. 115).
  treatmentDate: localDateSchema,
  currency: z.enum(CURRENCIES),
  paymentMethod: z.enum(PAYMENT_METHODS),
  orderReference: z.string().nullable(),
  bankAccountId: uuidSchema.nullable(),
  note: z.string().nullable(),
  // The basis for not charging VAT the person wrote; null when no line has a treatment with `freeBasis`.
  freeLegalBasis: z.string().nullable(),
  lines: z.array(salesDocumentLineSchema).max(MAX_DOCUMENT_LINES),
  totals: totalsSchema,
  // Null for a document in euro, and for a draft in another currency while there is no rate for its tax event.
  euro: salesDocumentEuroSchema.nullable(),
  // Which rate the sums in euro are made with: the one for the date of the tax event, or, of a note, the one of its
  // invoice. A note starts with `invoice`; every other document is `tax_event_date`.
  rateBasis: z.enum(RATE_BASES),
  // Of a note to an invoice in another currency: the rate its invoice was issued with, which the form offers. Null for
  // every other document.
  invoiceRate: salesDocumentRateSchema.nullable(),
  vatBreakdown: z.array(invoiceVatRowSchema),
  warnings: z.array(invoiceWarningSchema),
  // Only in the answer of a change of a draft that gave it another counterparty: the written lines whose VAT moved
  // with it. Empty in every other answer. A line with nothing written follows the counterparty and is not here.
  vatChanges: z.array(salesDocumentVatChangeSchema),
  // What stops „Издай“ of a draft; empty when it can be issued, and for every document that is not a draft.
  problems: z.array(salesDocumentProblemSchema),
  // The VAT month, the moment and the user of „Издай“; the month is null for a draft and for a proforma, which is not
  // a tax document and is in no sales journal.
  vatPeriod: periodSchema.nullable(),
  issuedAt: momentSchema.nullable(),
  issuedBy: userRefSchema.nullable(),
  version: versionSchema,
});
export type SalesDocument = z.infer<typeof salesDocumentSchema>;

// The PDF of an issued or a void document, made at the click from its sheet: the name of the file by its kind
// („faktura-0000000034.pdf“) and its bytes in base64, so the answer is JSON like every other one of the contract.
export const salesDocumentPdfSchema = z.object({
  fileName: z.string().regex(/^(faktura|kreditno-izvestie|debitno-izvestie|proforma)-\d{10}\.pdf$/),
  contentBase64: z.base64(),
});
export type SalesDocumentPdf = z.infer<typeof salesDocumentPdfSchema>;

// The UBL file of an issued invoice, credit note or debit note (UBL 2.1 by EN 16931), made at the click from what the
// issued document keeps, by the rule of packages/domain (ubl): the name of the file and its bytes in base64. A
// proforma, a draft and a void document have none.
export const salesDocumentUblSchema = z.object({
  fileName: z.string().regex(/^ubl-\d{10}\.xml$/),
  contentBase64: z.base64(),
});
export type SalesDocumentUbl = z.infer<typeof salesDocumentUblSchema>;

// The register.

export const SALES_DOCUMENTS_PAGE_SIZE = 100;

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

// „Фактура“: a new draft, made at once. One Idempotency-Key for a click, so a retry makes no second draft.
export const createSalesDocument = {
  name: 'createSalesDocument',
  method: 'POST',
  path: DOCUMENTS,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: true,
  params: companyParamsSchema,
  body: createSalesDocumentSchema,
  response: salesDocumentSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', ...IDEMPOTENCY_ERRORS],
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
  response: salesDocumentSchema,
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
  response: salesDocumentSchema,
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
  response: salesDocumentSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'NOT_ISSUED', 'DOCUMENT_VOID'],
} as const satisfies ApiRoute;

export const updateSalesDocument = {
  name: 'updateSalesDocument',
  method: 'PATCH',
  path: `${DOCUMENTS}/{documentId}`,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: false,
  params: salesDocumentParamsSchema,
  body: updateSalesDocumentSchema,
  response: salesDocumentSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'VERSION_CONFLICT', 'ALREADY_ISSUED'],
} as const satisfies ApiRoute;

// „Изтрий“: only a draft; its number stays a gap of the sequence.
export const deleteSalesDocument = {
  name: 'deleteSalesDocument',
  method: 'DELETE',
  path: `${DOCUMENTS}/{documentId}`,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: false,
  params: salesDocumentParamsSchema,
  response: z.undefined(),
  status: 204,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'ALREADY_ISSUED'],
} as const satisfies ApiRoute;

// „Издай“: only with nothing remaining, else 422 NOT_READY_TO_ISSUE with `details.problems`.
export const issueSalesDocument = {
  name: 'issueSalesDocument',
  method: 'POST',
  path: `${DOCUMENTS}/{documentId}/issue`,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: true,
  params: salesDocumentParamsSchema,
  body: issueSalesDocumentSchema,
  response: salesDocumentSchema,
  status: 200,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'VERSION_CONFLICT', ...IDEMPOTENCY_ERRORS, 'ALREADY_ISSUED', 'NOT_READY_TO_ISSUE'],
} as const satisfies ApiRoute;

export const getSalesDocumentPdf = {
  name: 'getSalesDocumentPdf',
  method: 'GET',
  path: `${DOCUMENTS}/{documentId}/pdf`,
  module: 'invoicing',
  access: 'read',
  idempotencyKey: false,
  params: salesDocumentParamsSchema,
  response: salesDocumentPdfSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'NOT_ISSUED'],
} as const satisfies ApiRoute;

// The UBL file. 409 NOT_ISSUED for a draft, 422 DOCUMENT_VOID for a void document, 422 NO_UBL for a proforma and for
// a document the standard cannot hold (the message says why).
export const getSalesDocumentUbl = {
  name: 'getSalesDocumentUbl',
  method: 'GET',
  path: `${DOCUMENTS}/{documentId}/ubl`,
  module: 'invoicing',
  access: 'read',
  idempotencyKey: false,
  params: salesDocumentParamsSchema,
  response: salesDocumentUblSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'NOT_ISSUED', 'DOCUMENT_VOID', 'NO_UBL'],
} as const satisfies ApiRoute;

// „Анулирай“: only an issued document, with a reason; an invoice with an issued note waits for the note, and a debit
// note waits for the credit notes that would take more than its invoice without it (HAS_ISSUED_NOTE). The reason,
// who and when are kept on the document and on its number.
export const voidSalesDocument = {
  name: 'voidSalesDocument',
  method: 'POST',
  path: `${DOCUMENTS}/{documentId}/void`,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: true,
  params: salesDocumentParamsSchema,
  body: voidSalesDocumentSchema,
  response: salesDocumentSchema,
  status: 200,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', ...IDEMPOTENCY_ERRORS, 'NOT_ISSUED', 'DOCUMENT_VOID', 'HAS_ISSUED_NOTE'],
} as const satisfies ApiRoute;

// „КИ“ and „ДИ“: a draft of a note to an issued invoice, in the sequence of the invoices. No credit note to an invoice
// its credit notes took in full (FULLY_CREDITED).
export const createSalesNote = {
  name: 'createSalesNote',
  method: 'POST',
  path: `${DOCUMENTS}/{documentId}/notes`,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: true,
  params: salesDocumentParamsSchema,
  body: createSalesNoteSchema,
  response: salesDocumentSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', ...IDEMPOTENCY_ERRORS, 'NOT_ISSUED', 'DOCUMENT_VOID', 'NOT_AN_INVOICE', 'FULLY_CREDITED'],
} as const satisfies ApiRoute;

// „Фактура по нея“: a draft of an invoice by an issued proforma. Not of one its invoices carry in full (FULLY_INVOICED),
// and not while an invoice by it is a draft (HAS_DRAFT).
export const createInvoiceByProforma = {
  name: 'createInvoiceByProforma',
  method: 'POST',
  path: `${DOCUMENTS}/{documentId}/invoice`,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: true,
  params: salesDocumentParamsSchema,
  response: salesDocumentSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', ...IDEMPOTENCY_ERRORS, 'NOT_ISSUED', 'DOCUMENT_VOID', 'NOT_A_PROFORMA', 'FULLY_INVOICED', 'HAS_DRAFT'],
} as const satisfies ApiRoute;

// „Нов документ на негово място“: a draft with what a void document says, tied to it. Not for a void invoice that
// fills a gap, and not while a document made in its place stands, a draft or an issued one (ALREADY_REPLACED).
export const createReplacementDocument = {
  name: 'createReplacementDocument',
  method: 'POST',
  path: `${DOCUMENTS}/{documentId}/replacement`,
  module: 'invoicing',
  access: 'write',
  idempotencyKey: true,
  params: salesDocumentParamsSchema,
  response: salesDocumentSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', ...IDEMPOTENCY_ERRORS, 'NOT_VOID', 'FILLS_GAP', 'ALREADY_REPLACED'],
} as const satisfies ApiRoute;
