import { z } from 'zod';
import { COUNTRY_CODE } from './countries.ts';
import { ADDRESS_PART_MAX_LENGTH } from './counterparties.ts';
import {
  companyParamsSchema,
  centsSchema,
  currencySchema,
  listQuerySchema,
  localDateSchema,
  momentSchema,
  nextCursorSchema,
  periodSchema,
  tooLongMessage,
  uuidSchema,
  versionSchema,
} from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The expenses of a company (GLOSSARY „Разход“): an uploaded file becomes an expense, the scan fills it, a person
// confirms it.

// The four statuses of an expense (GLOSSARY): „Сканира се“, „Чака потвърждение“, „Потвърден“, „Отхвърлен“.
export const EXPENSE_STATUSES = ['scanning', 'awaiting_confirmation', 'confirmed', 'rejected'] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

// The statuses of the blocks „За проверка“: what is being scanned or awaits a confirmation.
export const PENDING_EXPENSE_STATUSES = ['scanning', 'awaiting_confirmation'] as const;
export type PendingExpenseStatus = (typeof PENDING_EXPENSE_STATUSES)[number];

// The kinds of an expense: an invoice and its two notes. Nothing else is kept as an expense.
export const EXPENSE_KINDS = ['invoice', 'credit_note', 'debit_note'] as const;
export type ExpenseKind = (typeof EXPENSE_KINDS)[number];

// Why an expense is rejected (GLOSSARY „Отхвърлен“): it is not an invoice, it is a duplicate, it is not of this company,
// or another reason, said with a text.
export const EXPENSE_REJECT_REASONS = ['not_invoice', 'duplicate', 'not_ours', 'other'] as const;
export type ExpenseRejectReason = (typeof EXPENSE_REJECT_REASONS)[number];
export const EXPENSE_REJECT_TEXT_MAX = 200;
export const EXPENSE_REJECT_TEXT_REQUIRED_MESSAGE = 'Напиши защо отхвърляш разхода.';

// What an upload takes: a PDF, a JPG or a PNG of up to 20 MB (the limits of the dropzone of the web; 20 MB is under
// the 32 MB of a request to Claude), and how many files the web sends from one choice.
export const EXPENSE_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type ExpenseFileType = (typeof EXPENSE_FILE_TYPES)[number];
export const EXPENSE_FILE_MAX_BYTES = 20 * 1024 * 1024;
export const EXPENSE_FILES_MAX = 50;

// The texts of the refusals of a file, the same in the api and in the mocks.
export const UNSUPPORTED_FILE_TYPE_MESSAGE = 'Този вид файл не се приема. Качи PDF, JPG или PNG.';
export const FILE_EMPTY_MESSAGE = 'Файлът е празен. Качи го наново.';
export const FILE_TOO_LARGE_MESSAGE = 'Файлът е над 20 MB. Качи по-малък файл.';
export const FILE_NOT_UPLOADED_MESSAGE = 'Няма качен файл. Избери PDF, JPG или PNG.';

/**
 * What the first bytes of a file say it is: a PDF, a JPG or a PNG; null for anything else. The name and the type the
 * browser sends are not trusted.
 */
export function expenseFileTypeOf(bytes: Uint8Array): ExpenseFileType | null {
  const starts = (...head: number[]) => head.every((byte, at) => bytes[at] === byte);
  // "%PDF-"
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return 'application/pdf';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  return null;
}

// The image of a page of the file of an expense: a signed address valid for 5 minutes (ADR-0005) and its size in
// pixels.
export const expensePageImageSchema = z.object({
  url: z.url(),
  expiresAt: momentSchema,
  width: z.int().min(1),
  height: z.int().min(1),
});
export type ExpensePageImage = z.infer<typeof expensePageImageSchema>;

// A block of „За проверка“. While the scan runs only the file is known: the name and, once the job has made it, the
// image of the first page; the fields are null. After it: what the scan read, as printed in the document (the sum in
// the currency of the document), and how many errors and warnings the expense has. `kind` and `currency` are null
// until the scan reads them or a person chooses them: neither is guessed.
export const pendingExpenseSchema = z.object({
  id: uuidSchema,
  status: z.enum(PENDING_EXPENSE_STATUSES),
  fileName: z.string(),
  uploadedAt: momentSchema,
  firstPage: expensePageImageSchema.nullable(),
  kind: z.enum(EXPENSE_KINDS).nullable(),
  supplierName: z.string().nullable(),
  number: z.string().nullable(),
  issueDate: localDateSchema.nullable(),
  currency: currencySchema.nullable(),
  grossCents: centsSchema.nullable(),
  errorCount: z.int().min(0),
  warningCount: z.int().min(0),
});
export type PendingExpense = z.infer<typeof pendingExpenseSchema>;

// Every expense that is being scanned or awaits a confirmation, from the newest upload down. Not in pages: the screen
// shows them all and asks again every few seconds while one is being scanned.
export const pendingExpensesSchema = z.object({ items: z.array(pendingExpenseSchema) });
export type PendingExpenses = z.infer<typeof pendingExpensesSchema>;

// The body of an upload: multipart/form-data with one file in the field `file`.
export const uploadExpenseSchema = z.object({ file: z.file() });

// The answer of an upload: the new expense, or, when the company already has an expense of the same file (the same
// bytes), that expense (`alreadyUploaded`), in whatever status it is.
export const uploadedExpenseSchema = z.object({
  expenseId: uuidSchema,
  status: z.enum(EXPENSE_STATUSES),
  alreadyUploaded: z.boolean(),
});
export type UploadedExpense = z.infer<typeof uploadedExpenseSchema>;

export const uploadExpense = {
  name: 'uploadExpense',
  method: 'POST',
  path: '/companies/{companyId}/expenses',
  module: 'documents',
  access: 'write',
  idempotencyKey: true,
  params: companyParamsSchema,
  body: uploadExpenseSchema,
  bodyType: 'multipart',
  response: uploadedExpenseSchema,
  status: 200,
  errors: [
    'VALIDATION_FAILED',
    'IDEMPOTENCY_KEY_REQUIRED',
    'IDEMPOTENCY_KEY_REUSED',
    'FORBIDDEN',
    'FILE_NOT_UPLOADED',
    'UNSUPPORTED_FILE_TYPE',
    'FILE_TOO_LARGE',
    'FILE_EMPTY',
    'STORAGE_NOT_CONFIGURED',
  ],
} as const satisfies ApiRoute;

export const listPendingExpenses = {
  name: 'listPendingExpenses',
  method: 'GET',
  path: '/companies/{companyId}/expenses/pending',
  module: 'documents',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  response: pendingExpensesSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'STORAGE_NOT_CONFIGURED'],
} as const satisfies ApiRoute;

// --- The drawer of an expense: the form and what is flagged --------------------------------------------------------

export const EXPENSE_NOT_FOUND_MESSAGE = 'Няма такъв разход';
export const EXPENSE_VERSION_CONFLICT_MESSAGE = 'Разходът е променен от друг. Виж текущите данни и опитай пак.';
// A document prints at most this many rates or grounds: one line for each treatment of an expense.
export const EXPENSE_LINES_MAX = 5;

const SEVERITIES = ['error', 'warning'] as const;

// How many signs a text of the form holds. The scan reads by the same limits: a longer text is not taken.
/** The two ЕИК of the form of an expense: of the supplier and of the recipient. */
export const EIK_FIELDS = ['supplierEik', 'recipientEik'] as const;

export const EXPENSE_TEXT_MAX = {
  supplierName: 200,
  supplierEik: 20,
  supplierVatNumber: 20,
  supplierIban: 42,
  supplierStreet: ADDRESS_PART_MAX_LENGTH,
  supplierStreetNumber: ADDRESS_PART_MAX_LENGTH,
  supplierCity: ADDRESS_PART_MAX_LENGTH,
  supplierPostalCode: ADDRESS_PART_MAX_LENGTH,
  supplierRegion: ADDRESS_PART_MAX_LENGTH,
  recipientName: 200,
  recipientEik: 20,
  recipientVatNumber: 20,
  number: 50,
  description: 200,
  correctedNumber: 50,
} as const;

// A text of the form: null when empty, else up to `max` signs.
const textField = (max: number) => z.string().max(max, { error: tooLongMessage(max) }).nullable();

// A line by rate: one for each rate or ground printed in the document, with its base and its VAT in cents of the
// currency of the document, as printed. Nothing is worked out from them (ADR-0003); null: not typed yet.
export const rateLineSchema = z.object({
  vatTreatmentId: uuidSchema,
  netCents: centsSchema.nullable(),
  vatCents: centsSchema.nullable(),
});
export type RateLineInput = z.infer<typeof rateLineSchema>;

// The form of an expense, in its groups. „Доставчик“: the name, the ЕИК, the VAT number, the country (ISO 3166-1
// alpha-2), the IBAN and the address in the parts a counterparty keeps it in (a new counterparty takes them at the
// confirmation). „Получател“: the name, the ЕИК and the VAT number the document prints for its recipient; all null:
// nothing was read, and the recipient is the company itself. „Документ“: the kind, the number as printed (a foreign one
// has letters and dashes), the dates, the description, and of a note the number and the date of its invoice. „Суми“:
// the currency, the lines by rate and the total printed in the document. The kind and the currency are null until the
// scan reads them or a person chooses them, and an expense is not confirmed without them. The IBAN, the address and
// the due date are not required: empty, they flag nothing.
export const expenseFieldsSchema = z.object({
  supplierName: textField(EXPENSE_TEXT_MAX.supplierName),
  supplierEik: textField(EXPENSE_TEXT_MAX.supplierEik),
  supplierVatNumber: textField(EXPENSE_TEXT_MAX.supplierVatNumber),
  supplierCountry: z.string().regex(COUNTRY_CODE).nullable(),
  supplierIban: textField(EXPENSE_TEXT_MAX.supplierIban),
  supplierStreet: textField(EXPENSE_TEXT_MAX.supplierStreet),
  supplierStreetNumber: textField(EXPENSE_TEXT_MAX.supplierStreetNumber),
  supplierCity: textField(EXPENSE_TEXT_MAX.supplierCity),
  supplierPostalCode: textField(EXPENSE_TEXT_MAX.supplierPostalCode),
  supplierRegion: textField(EXPENSE_TEXT_MAX.supplierRegion),
  recipientName: textField(EXPENSE_TEXT_MAX.recipientName),
  recipientEik: textField(EXPENSE_TEXT_MAX.recipientEik),
  recipientVatNumber: textField(EXPENSE_TEXT_MAX.recipientVatNumber),
  kind: z.enum(EXPENSE_KINDS).nullable(),
  number: textField(EXPENSE_TEXT_MAX.number),
  issueDate: localDateSchema.nullable(),
  taxEventDate: localDateSchema.nullable(),
  receivedDate: localDateSchema.nullable(),
  dueDate: localDateSchema.nullable(),
  description: textField(EXPENSE_TEXT_MAX.description),
  correctedNumber: textField(EXPENSE_TEXT_MAX.correctedNumber),
  correctedIssueDate: localDateSchema.nullable(),
  currency: currencySchema.nullable(),
  lines: z.array(rateLineSchema).max(EXPENSE_LINES_MAX),
  grossCents: centsSchema.nullable(),
});
export type ExpenseFieldsInput = z.infer<typeof expenseFieldsSchema>;

// One flagged thing of an expense (GLOSSARY „Бележка“): a note of its scan or a check of the code, shown the same way.
// `field` is the field it stands under (null: the whole expense): a name of the form, `gross`, `lines`, or
// `line-<place from 0>-treatment`, `-net`, `-vat`. `fields` are the fields it is fixed at. `options`: the values the
// scan hesitates between, as a person reads them; `values`, when given, are the same ones as the form holds them, in
// the same order (a date 'YYYY-MM-DD', a sum in cents, a kind, a code of a country or a currency, the id of a
// treatment): without them an option is the value itself. `rejectOnly`: only a rejection fixes it. `expenseId`: the
// other expense it is about.
export const expenseProblemSchema = z.object({
  id: z.string().min(1),
  field: z.string().nullable(),
  severity: z.enum(SEVERITIES),
  text: z.string().min(1),
  options: z.array(z.string()).optional(),
  values: z.array(z.string()).optional(),
  fields: z.array(z.string()),
  rejectOnly: z.boolean().optional(),
  expenseId: uuidSchema.optional(),
});
export type ExpenseProblemView = z.infer<typeof expenseProblemSchema>;

// The one line under the group „Доставчик“: what the check of the supplier found (VIES and the counterparties of the
// company). Null: nothing to say yet.
export const expenseSupplierCheckSchema = z.object({
  tone: z.enum(['ok', 'warning', 'muted']),
  text: z.string().min(1),
  // The counterparty of the company with the ЕИК or the VAT number of the supplier; null: it is added at the confirmation.
  counterpartyId: uuidSchema.nullable(),
});

// The sum of an expense in another currency in euro, known before the confirmation: by the rate of the ECB (units of
// the currency for one euro, as published: "1.084200") for the date of the tax event, and without one for the date of
// issue; `rateDate` is the day the rate is of. `fixed`: the rate is the fixed one of the lev ("1.95583"), the same on
// every date and never looked up among the rates of the ECB. Null: the expense is in euro, has no sums yet, or has no
// rate (then an error says so).
export const expenseEuroSchema = z.object({
  grossEurCents: centsSchema,
  rate: z.string().regex(/^\d+(\.\d+)?$/),
  rateDate: localDateSchema,
  fixed: z.boolean(),
});

export const expensePageSchema = z.object({ pageNumber: z.int().min(1), image: expensePageImageSchema });

// Why a rejected expense was rejected; the text only of the reason `other`.
export const expenseRejectionSchema = z.object({ reason: z.enum(EXPENSE_REJECT_REASONS), text: z.string().nullable() });
export type ExpenseRejection = z.infer<typeof expenseRejectionSchema>;

// Where a field of the form is on a page of the file, as the scan gave it: a rectangle in pixels of the image of the
// page `page` (a `pageNumber` of `pages`), always inside it. `field` is named as in a problem. `read`: what the AI read
// there (null: it could not read it). `severity`: the field carries the label „AI: …“ over the picture, in this tone;
// null: no label, because nothing is flagged on the field or a person changed it. A field without a place is not here.
export const expensePlaceSchema = z.object({
  field: z.string().min(1),
  page: z.int().min(1),
  x: z.int().min(0),
  y: z.int().min(0),
  width: z.int().min(1),
  height: z.int().min(1),
  read: z.string().nullable(),
  severity: z.enum(SEVERITIES).nullable(),
});

// An expense as its drawer shows it: the form, the pages of its file as images, the places of its fields on them, and
// what is flagged, the errors first.
// While it is being scanned for the first time the form is empty and nothing is flagged. `everConfirmed`: it was
// confirmed at some time, so it is never deleted or moved. `rejection`: of a rejected one, why. `suggestedRejectReason`:
// the reason „Отхвърли“ offers first, when what is flagged says it (another recipient, a duplicate, not an invoice).
// `rejectOnly` of a problem: only a rejection fixes it (a duplicate, a document that is not an invoice); another
// recipient is not such a one, since a person corrects a recipient the scan misread.
// `moveTo`: the other company of the person that the document names as its recipient, when the expense may be moved
// there; null: there is no such company, or the expense is not one that is moved.
// `eikFromVatNumber`: the ЕИК fields whose value neither the scan read nor a person typed: of a Bulgarian company
// printed with its VAT number alone, the ЕИК is the nine digits of that number, and the form says so under the field.
export const expenseSchema = expenseFieldsSchema.extend({
  id: uuidSchema,
  version: versionSchema,
  status: z.enum(EXPENSE_STATUSES),
  everConfirmed: z.boolean(),
  rejection: expenseRejectionSchema.nullable(),
  suggestedRejectReason: z.enum(EXPENSE_REJECT_REASONS).nullable(),
  moveTo: z.object({ companyId: uuidSchema, name: z.string() }).nullable(),
  eikFromVatNumber: z.array(z.enum(EIK_FIELDS)),
  fileName: z.string(),
  uploadedAt: momentSchema,
  pages: z.array(expensePageSchema),
  places: z.array(expensePlaceSchema),
  problems: z.array(expenseProblemSchema),
  supplierCheck: expenseSupplierCheckSchema.nullable(),
  euro: expenseEuroSchema.nullable(),
});
export type Expense = z.infer<typeof expenseSchema>;

export const expenseParamsSchema = companyParamsSchema.extend({ expenseId: uuidSchema });

// The body of PATCH /expenses/{expenseId}: the whole form as it is typed, with the `version` the client read.
export const updateExpenseSchema = expenseFieldsSchema.extend({ version: versionSchema });
export type UpdateExpense = z.infer<typeof updateExpenseSchema>;

// „Вярно е“ on a warning: the id of the problem, with the `version` the client read.
export const dismissExpenseProblemSchema = z.object({ version: versionSchema, problemId: z.string().min(1) });
export type DismissExpenseProblem = z.infer<typeof dismissExpenseProblemSchema>;

// „Сканирай наново“: with the `version` the client read.
export const rescanExpenseSchema = z.object({ version: versionSchema });
export type RescanExpense = z.infer<typeof rescanExpenseSchema>;

// An expense of another company is the same refusal as one that does not exist: 404 NOT_FOUND.
export const getExpense = {
  name: 'getExpense',
  method: 'GET',
  path: '/companies/{companyId}/expenses/{expenseId}',
  module: 'documents',
  access: 'read',
  idempotencyKey: false,
  params: expenseParamsSchema,
  response: expenseSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'STORAGE_NOT_CONFIGURED'],
} as const satisfies ApiRoute;

// A change of the form of an expense that awaits a confirmation. The sums are kept as typed, never worked out. After a
// change of the ЕИК, the VAT number or the country of the supplier the check of the supplier runs again.
export const updateExpense = {
  name: 'updateExpense',
  method: 'PATCH',
  path: '/companies/{companyId}/expenses/{expenseId}',
  module: 'documents',
  access: 'write',
  idempotencyKey: false,
  params: expenseParamsSchema,
  body: updateExpenseSchema,
  response: expenseSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'VERSION_CONFLICT', 'EXPENSE_NOT_AWAITING_CONFIRMATION', 'STORAGE_NOT_CONFIGURED'],
} as const satisfies ApiRoute;

export const dismissExpenseProblem = {
  name: 'dismissExpenseProblem',
  method: 'POST',
  path: '/companies/{companyId}/expenses/{expenseId}/dismissals',
  module: 'documents',
  access: 'write',
  idempotencyKey: false,
  params: expenseParamsSchema,
  body: dismissExpenseProblemSchema,
  response: expenseSchema,
  status: 200,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'VERSION_CONFLICT', 'EXPENSE_NOT_AWAITING_CONFIRMATION', 'STORAGE_NOT_CONFIGURED'],
} as const satisfies ApiRoute;

// „Потвърди“: a person says the data is what the document prints, with the `version` the client read.
export const confirmExpenseSchema = z.object({ version: versionSchema });
export type ConfirmExpense = z.infer<typeof confirmExpenseSchema>;

// The expense becomes „Потвърден“: it keeps the snapshot of its two sides as printed and its sums in euro with their
// rate; a new supplier becomes a counterparty of the company, one the company has is linked. An error stops it (409
// EXPENSE_HAS_ERRORS, the message names the first one); the warnings do not.
export const confirmExpense = {
  name: 'confirmExpense',
  method: 'POST',
  path: '/companies/{companyId}/expenses/{expenseId}/confirmation',
  module: 'documents',
  access: 'write',
  idempotencyKey: false,
  params: expenseParamsSchema,
  body: confirmExpenseSchema,
  response: expenseSchema,
  status: 200,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'VERSION_CONFLICT', 'EXPENSE_NOT_AWAITING_CONFIRMATION', 'EXPENSE_HAS_ERRORS', 'STORAGE_NOT_CONFIGURED'],
} as const satisfies ApiRoute;

// --- The table „Потвърдени“ ----------------------------------------------------------------------------------------

export const CONFIRMED_EXPENSES_PAGE_SIZE = 100;

// A row of the table: a confirmed expense, or a rejected one, which stays in sight with its reason. `month` is the
// month the row stands under: of its date of issue, and of a rejected expense without one, of the day it was received.
// `grossCents` is the sum in the currency of the document as the row shows it: of a credit note with a minus.
// `grossEurCents` is the same sum in euro, the one the sum of its month counts; null for a rejected expense, which is in
// no sum. The supplier is the one of the snapshot of the expense, as printed in the document. A confirmed expense has
// its number, its kind, its currency, its date and its sum; a rejected one may have none of them (a document that is
// not an invoice).
export const confirmedExpenseSchema = z.object({
  id: uuidSchema,
  kind: z.enum(EXPENSE_KINDS).nullable(),
  status: z.enum(['confirmed', 'rejected']),
  month: periodSchema,
  number: z.string().nullable(),
  issueDate: localDateSchema.nullable(),
  supplierName: z.string(),
  fileName: z.string(),
  currency: currencySchema.nullable(),
  grossCents: centsSchema.nullable(),
  grossEurCents: centsSchema.nullable(),
  rejection: expenseRejectionSchema.nullable(),
});
export type ConfirmedExpense = z.infer<typeof confirmedExpenseSchema>;

// A month of the table with the sum of what was confirmed in it, in euro, of the whole month and not of the rows read
// so far: the invoices and the debit notes less the credit notes, an expense in another currency by its rate.
export const confirmedExpensesMonthSchema = z.object({ month: periodSchema, confirmedEurCents: centsSchema });

// A page of the table, from the newest date of issue down, 100 expenses a page; `months` are the months of the rows of
// this page. The rejected expenses are rows of the table and are in no sum.
export const confirmedExpensesSchema = z.object({
  items: z.array(confirmedExpenseSchema),
  nextCursor: nextCursorSchema,
  months: z.array(confirmedExpensesMonthSchema),
});
export type ConfirmedExpenses = z.infer<typeof confirmedExpensesSchema>;

export const listConfirmedExpenses = {
  name: 'listConfirmedExpenses',
  method: 'GET',
  path: '/companies/{companyId}/expenses',
  module: 'documents',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  query: listQuerySchema,
  response: confirmedExpensesSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// „Сканирай наново“. On an expense that awaits a confirmation: it is being scanned again („Сканира се“), and the new
// scan takes the place of its values, of the ones a person typed too. On a confirmed expense nothing is replaced: it is
// scanned, then awaits a confirmation with the values it had, and each field the new scan read otherwise carries a
// warning with the two values to choose from. Its file and the day it was received stay.
export const rescanExpense = {
  name: 'rescanExpense',
  method: 'POST',
  path: '/companies/{companyId}/expenses/{expenseId}/rescan',
  module: 'documents',
  access: 'write',
  idempotencyKey: false,
  params: expenseParamsSchema,
  body: rescanExpenseSchema,
  response: expenseSchema,
  status: 200,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'VERSION_CONFLICT', 'EXPENSE_NOT_AWAITING_CONFIRMATION', 'STORAGE_NOT_CONFIGURED'],
} as const satisfies ApiRoute;

// --- What a person does with an expense besides confirming it ------------------------------------------------------

// „Отхвърли“: the reason, one of the four, with the `version` the client read. `other` asks for the text; the text of
// another reason is not kept.
export const rejectExpenseSchema = z.object({
  version: versionSchema,
  reason: z.enum(EXPENSE_REJECT_REASONS),
  text: z.string().max(EXPENSE_REJECT_TEXT_MAX, { error: tooLongMessage(EXPENSE_REJECT_TEXT_MAX) }).nullable().optional(),
});
export type RejectExpense = z.infer<typeof rejectExpenseSchema>;

// An action on an expense that needs only the `version` the client read.
export const expenseVersionSchema = z.object({ version: versionSchema });
export type ExpenseVersion = z.infer<typeof expenseVersionSchema>;

const ACTION_ERRORS = ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'VERSION_CONFLICT', 'STORAGE_NOT_CONFIGURED'] as const;

// The expense that awaits a confirmation becomes „Отхвърлен“ with its reason: it stays a row of the table, with its
// sum struck through, and is in no sum.
export const rejectExpense = {
  name: 'rejectExpense',
  method: 'POST',
  path: '/companies/{companyId}/expenses/{expenseId}/rejection',
  module: 'documents',
  access: 'write',
  idempotencyKey: false,
  params: expenseParamsSchema,
  body: rejectExpenseSchema,
  response: expenseSchema,
  status: 200,
  errors: [...ACTION_ERRORS, 'EXPENSE_NOT_AWAITING_CONFIRMATION'],
} as const satisfies ApiRoute;

// „Върни за проверка“ on a rejected expense and „Поправи“ on a confirmed one: it awaits a confirmation again, with the
// values it has. Of an expense in another status: 409 EXPENSE_NOT_REOPENED.
export const reopenExpense = {
  name: 'reopenExpense',
  method: 'POST',
  path: '/companies/{companyId}/expenses/{expenseId}/reopening',
  module: 'documents',
  access: 'write',
  idempotencyKey: false,
  params: expenseParamsSchema,
  body: expenseVersionSchema,
  response: expenseSchema,
  status: 200,
  errors: [...ACTION_ERRORS, 'EXPENSE_NOT_REOPENED'],
} as const satisfies ApiRoute;

// „Изтрий“: only an expense that was never confirmed (else 409 EXPENSE_WAS_CONFIRMED) and is not being scanned. Its
// file goes with it, unless another expense is of the same file.
export const deleteExpense = {
  name: 'deleteExpense',
  method: 'DELETE',
  path: '/companies/{companyId}/expenses/{expenseId}',
  module: 'documents',
  access: 'write',
  idempotencyKey: false,
  params: expenseParamsSchema,
  response: z.undefined(),
  status: 204,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'EXPENSE_NOT_AWAITING_CONFIRMATION', 'EXPENSE_WAS_CONFIRMED', 'STORAGE_NOT_CONFIGURED'],
} as const satisfies ApiRoute;

// „Премести във …“: the company the document names as its recipient, with the `version` the client read.
export const moveExpenseSchema = z.object({ version: versionSchema, companyId: uuidSchema });
export type MoveExpense = z.infer<typeof moveExpenseSchema>;

// The expense and its file leave this company and are in the other one, where the expense awaits a confirmation. Only
// an expense that was never confirmed (else 409 EXPENSE_WAS_CONFIRMED), and only into the company its document names as
// the recipient, when the person has an access to it (else 409 EXPENSE_NOT_MOVED: the same for a company that does not
// exist, one without an access and one that is not the recipient).
export const moveExpense = {
  name: 'moveExpense',
  method: 'POST',
  path: '/companies/{companyId}/expenses/{expenseId}/move',
  module: 'documents',
  access: 'write',
  idempotencyKey: false,
  params: expenseParamsSchema,
  body: moveExpenseSchema,
  response: z.object({ companyId: uuidSchema, expenseId: uuidSchema }),
  status: 200,
  errors: [...ACTION_ERRORS, 'EXPENSE_NOT_AWAITING_CONFIRMATION', 'EXPENSE_WAS_CONFIRMED', 'EXPENSE_NOT_MOVED'],
} as const satisfies ApiRoute;
