import { z } from 'zod';
import { COUNTRY_CODE } from './countries.ts';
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
// the currency of the document), and how many errors and warnings the expense has.
export const pendingExpenseSchema = z.object({
  id: uuidSchema,
  status: z.enum(PENDING_EXPENSE_STATUSES),
  fileName: z.string(),
  uploadedAt: momentSchema,
  firstPage: expensePageImageSchema.nullable(),
  kind: z.enum(EXPENSE_KINDS),
  supplierName: z.string().nullable(),
  number: z.string().nullable(),
  issueDate: localDateSchema.nullable(),
  currency: currencySchema,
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
export const EXPENSE_TEXT_MAX = {
  supplierName: 200,
  supplierEik: 20,
  supplierVatNumber: 20,
  supplierIban: 42,
  number: 50,
  description: 200,
  correctedNumber: 50,
} as const;

// A text of the form: null when empty, else up to `max` signs.
const textField = (max: number) => z.string().max(max, { error: tooLongMessage(max) }).nullable();

// A line by rate: one for each rate or ground printed in the document, with its base and its VAT in cents of the
// currency of the document, as printed. Nothing is worked out from them (ADR-0003); null: not typed yet.
export const expenseLineSchema = z.object({
  vatTreatmentId: uuidSchema,
  netCents: centsSchema.nullable(),
  vatCents: centsSchema.nullable(),
});
export type ExpenseLineInput = z.infer<typeof expenseLineSchema>;

// The form of an expense, in its three groups. „Доставчик“: the name, the ЕИК, the VAT number, the country (ISO 3166-1
// alpha-2) and the IBAN. „Документ“: the kind, the number as printed (a foreign one has letters and dashes), the dates,
// the description, and of a note the number and the date of its invoice. „Суми“: the currency, the lines by rate and
// the total printed in the document. The IBAN and the due date are not required: empty, they flag nothing.
export const expenseFieldsSchema = z.object({
  supplierName: textField(EXPENSE_TEXT_MAX.supplierName),
  supplierEik: textField(EXPENSE_TEXT_MAX.supplierEik),
  supplierVatNumber: textField(EXPENSE_TEXT_MAX.supplierVatNumber),
  supplierCountry: z.string().regex(COUNTRY_CODE).nullable(),
  supplierIban: textField(EXPENSE_TEXT_MAX.supplierIban),
  kind: z.enum(EXPENSE_KINDS),
  number: textField(EXPENSE_TEXT_MAX.number),
  issueDate: localDateSchema.nullable(),
  taxEventDate: localDateSchema.nullable(),
  receivedDate: localDateSchema.nullable(),
  dueDate: localDateSchema.nullable(),
  description: textField(EXPENSE_TEXT_MAX.description),
  correctedNumber: textField(EXPENSE_TEXT_MAX.correctedNumber),
  correctedIssueDate: localDateSchema.nullable(),
  currency: currencySchema,
  lines: z.array(expenseLineSchema).max(EXPENSE_LINES_MAX),
  grossCents: centsSchema.nullable(),
});
export type ExpenseFieldsInput = z.infer<typeof expenseFieldsSchema>;

// One flagged thing of an expense (GLOSSARY „Бележка“): a note of its scan or a check of the code, shown the same way.
// `field` is the field it stands under (null: the whole expense): a name of the form, `gross`, `lines`, or
// `line-<place from 0>-treatment`, `-net`, `-vat`. `fields` are the fields it is fixed at. `options`: the values the
// scan hesitates between. `rejectOnly`: only a rejection fixes it. `expenseId`: the other expense it is about.
export const expenseProblemSchema = z.object({
  id: z.string().min(1),
  field: z.string().nullable(),
  severity: z.enum(SEVERITIES),
  text: z.string().min(1),
  options: z.array(z.string()).optional(),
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
// issue; `rateDate` is the day the rate is of. Null: the expense is in euro, has no sums yet, or has no rate (then an
// error says so).
export const expenseEuroSchema = z.object({
  grossEurCents: centsSchema,
  rate: z.string().regex(/^\d+(\.\d+)?$/),
  rateDate: localDateSchema,
});

export const expensePageSchema = z.object({ pageNumber: z.int().min(1), image: expensePageImageSchema });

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
// While it is being scanned the form is empty and nothing is flagged.
export const expenseSchema = expenseFieldsSchema.extend({
  id: uuidSchema,
  version: versionSchema,
  status: z.enum(EXPENSE_STATUSES),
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

// A confirmed expense in the table. `grossCents` is the sum in the currency of the document as the row shows it: of a
// credit note with a minus. The supplier is the one of the snapshot of the expense, as printed in the document.
export const confirmedExpenseSchema = z.object({
  id: uuidSchema,
  kind: z.enum(EXPENSE_KINDS),
  status: z.enum(['confirmed']),
  number: z.string(),
  issueDate: localDateSchema,
  supplierName: z.string(),
  currency: currencySchema,
  grossCents: centsSchema,
});
export type ConfirmedExpense = z.infer<typeof confirmedExpenseSchema>;

// A month of the table with the sum of what was confirmed in it, in euro, of the whole month and not of the rows read
// so far: the invoices and the debit notes less the credit notes, an expense in another currency by its rate.
export const confirmedExpensesMonthSchema = z.object({ month: periodSchema, confirmedEurCents: centsSchema });

// A page of the table, from the newest date of issue down, 100 expenses a page. A row belongs to the month of its date
// of issue; `months` are the months of the rows of this page.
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

// „Сканирай наново“ on an expense that awaits a confirmation: it is being scanned again („Сканира се“), and the new
// scan takes the place of its values, of the ones a person typed too. Its file and the day it was received stay.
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
