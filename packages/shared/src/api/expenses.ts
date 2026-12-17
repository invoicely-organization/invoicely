import { z } from 'zod';
import { companyParamsSchema, centsSchema, currencySchema, localDateSchema, momentSchema, uuidSchema } from './primitives.ts';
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
