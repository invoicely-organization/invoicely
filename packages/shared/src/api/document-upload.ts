import { z } from 'zod';
import { DOCUMENT_DIRECTIONS } from '../enums.ts';
import { DOCUMENT_FIELD_ERROR_MESSAGES } from './documents.ts';
import { companyParamsSchema, uuidSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The upload of a document (INV-133; ADR-002 §9 "Файлове" and "Документи"): the browser asks for a signed address,
// PUTs the file straight to Storage, then creates the document, which starts the AI extraction (202 and a job). An
// expense without a document (Discovery 3) is a document of its own, created from the fields the accountant types.

// The limits of an upload, said once here: the screen and the api read them from this place.
export const MAX_FILE_SIZE_BYTES = 20_971_520; // 20 MB
export const ACCEPTED_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type AcceptedFileType = (typeof ACCEPTED_FILE_TYPES)[number];
export const MAX_FILES_PER_UPLOAD = 50;

// How an expense without a document was paid: with the company's card, in cash or by bank transfer.
export const PAYMENT_METHODS = ['card', 'cash', 'bank'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

// The texts of the field errors (ADR-002 §8: the messages are in Bulgarian).
// „Задължително поле“ is the message of the existing code REQUIRED (INV-116); `fieldErrorsOf` gives it that code.
export const REQUIRED_FIELD_MESSAGE = DOCUMENT_FIELD_ERROR_MESSAGES.REQUIRED;
export const UNSUPPORTED_FILE_TYPE_MESSAGE = 'Форматът не се поддържа. Качи PDF, JPG или PNG.';
export const FILE_TOO_LARGE_MESSAGE = 'Файлът е над 20 MB.';
export const FILE_EMPTY_MESSAGE = 'Файлът е празен.';
export const DATE_IN_FUTURE_MESSAGE = 'Датата не може да е в бъдещето';
export const DESCRIPTION_TOO_SHORT_MESSAGE = 'Опиши разхода с поне 10 знака';
export const FILE_NOT_UPLOADED_MESSAGE = 'Файлът още не е качен.';
export const FILE_ALREADY_HAS_DOCUMENT_MESSAGE = 'Този файл вече е качен';

const MIN_DESCRIPTION_LENGTH = 10;
const MAX_DESCRIPTION_LENGTH = 500;

// A missing field answers "Задължително поле"; any other wrong value keeps the message of its check.
function requiredError(issue: { input?: unknown }): string | undefined {
  return issue.input === undefined ? REQUIRED_FIELD_MESSAGE : undefined;
}

// Today in Sofia as YYYY-MM-DD (ADR-001 §6: the accounting date is text, never a JavaScript Date).
function todaySofia(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: 'year' | 'month' | 'day') => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

// A field error with a code of ERROR_CODES carries it in `params.code` (zod has no free issue codes); `fieldErrorsOf`
// (errors.ts) puts it in `details.fields`.
const mimeSchema = z
  .string({ error: requiredError })
  .refine((value) => ACCEPTED_FILE_TYPES.some((t) => t === value), {
    message: UNSUPPORTED_FILE_TYPE_MESSAGE,
    params: { code: 'UNSUPPORTED_FILE_TYPE' },
  })
  .meta({ enum: [...ACCEPTED_FILE_TYPES] });

const sizeBytesSchema = z
  .int({ error: requiredError })
  .refine((value) => value >= 1, { message: FILE_EMPTY_MESSAGE, params: { code: 'FILE_EMPTY' }, abort: true })
  .refine((value) => value <= MAX_FILE_SIZE_BYTES, { message: FILE_TOO_LARGE_MESSAGE, params: { code: 'FILE_TOO_LARGE' } })
  .meta({ minimum: 1, maximum: MAX_FILE_SIZE_BYTES });

// The SHA-256 of the file, which the browser computes: 64 hexadecimal characters, lower case (ADR-003 §6: one file
// per company and hash).
export const sha256Schema = z.string({ error: requiredError }).regex(/^[0-9a-f]{64}$/);

// The request of POST /files/upload-url.
export const fileUploadUrlRequestSchema = z.object({
  originalName: z
    .string({ error: requiredError })
    .min(1, { error: REQUIRED_FIELD_MESSAGE })
    .max(255),
  mime: mimeSchema,
  sizeBytes: sizeBytesSchema,
  sha256: sha256Schema,
});
export type FileUploadUrlRequest = z.infer<typeof fileUploadUrlRequestSchema>;

// The answer of POST /files/upload-url. A file the company already has (same sha256, ADR-003 §6) returns the first
// record: `alreadyUploaded` is true, `uploadUrl` is null and `documentId` is its document, if it has one. A new file
// gets the signed address the browser PUTs it to (ADR-002 §13).
export const fileUploadUrlSchema = z.object({
  fileId: uuidSchema,
  uploadUrl: z.url().nullable(),
  alreadyUploaded: z.boolean(),
  documentId: uuidSchema.nullable(),
});
export type FileUploadUrl = z.infer<typeof fileUploadUrlSchema>;

// The request of POST /documents: the uploaded file and its direction; without a direction the extraction decides it
// by who the buyer is („Разпознай сам“).
export const createDocumentRequestSchema = z.object({
  fileId: uuidSchema,
  direction: z.enum(DOCUMENT_DIRECTIONS).optional(),
});
export type CreateDocumentRequest = z.infer<typeof createDocumentRequestSchema>;

// The answer of POST /documents (202): the new document and the job of its extraction (GET /jobs/{jobId}).
export const documentAcceptedSchema = z.object({ documentId: uuidSchema, jobId: uuidSchema });
export type DocumentAccepted = z.infer<typeof documentAcceptedSchema>;

// The request of POST /documents/manual: an expense without a document. `issueDate` is not after today in Sofia;
// `description` is 10 to 500 characters after trimming the ends; the amount is in euro cents, euro only.
export const manualDocumentRequestSchema = z.object({
  issueDate: z.iso
    .date({ error: requiredError })
    .refine((value) => value <= todaySofia(), { message: DATE_IN_FUTURE_MESSAGE, params: { code: 'DATE_IN_FUTURE' } }),
  grossCents: z.int({ error: requiredError }).min(1),
  currency: z.literal('EUR', { error: requiredError }),
  description: z
    .string({ error: requiredError })
    .trim()
    .min(1, { error: REQUIRED_FIELD_MESSAGE, abort: true })
    .refine((value) => value.length >= MIN_DESCRIPTION_LENGTH, {
      message: DESCRIPTION_TOO_SHORT_MESSAGE,
      params: { code: 'DESCRIPTION_TOO_SHORT' },
      abort: true,
    })
    .max(MAX_DESCRIPTION_LENGTH),
  paymentMethod: z.enum(PAYMENT_METHODS, { error: requiredError }),
  fileId: uuidSchema.optional(),
});
export type ManualDocumentRequest = z.infer<typeof manualDocumentRequestSchema>;

// The answer of POST /documents/manual (201): only the id; the document itself is GET /documents/{id} (INV-116).
export const manualDocumentCreatedSchema = z.object({ documentId: uuidSchema });
export type ManualDocumentCreated = z.infer<typeof manualDocumentCreatedSchema>;

export const createFileUploadUrl = {
  name: 'createFileUploadUrl',
  method: 'POST',
  path: '/companies/{companyId}/files/upload-url',
  module: 'files',
  access: 'write',
  idempotencyKey: true,
  params: companyParamsSchema,
  body: fileUploadUrlRequestSchema,
  response: fileUploadUrlSchema,
  status: 200,
  errors: [
    'VALIDATION_FAILED',
    'IDEMPOTENCY_KEY_REQUIRED',
    'IDEMPOTENCY_KEY_REUSED',
    'FORBIDDEN',
    'NOT_FOUND',
    'STORAGE_NOT_CONFIGURED',
  ],
} as const satisfies ApiRoute;

export const createDocument = {
  name: 'createDocument',
  method: 'POST',
  path: '/companies/{companyId}/documents',
  module: 'documents',
  access: 'write',
  idempotencyKey: true,
  params: companyParamsSchema,
  body: createDocumentRequestSchema,
  response: documentAcceptedSchema,
  status: 202,
  errors: [
    'VALIDATION_FAILED',
    'IDEMPOTENCY_KEY_REQUIRED',
    'IDEMPOTENCY_KEY_REUSED',
    'FORBIDDEN',
    'NOT_FOUND',
    'FILE_NOT_UPLOADED',
    'FILE_ALREADY_HAS_DOCUMENT',
    'STORAGE_NOT_CONFIGURED',
  ],
} as const satisfies ApiRoute;

export const createManualDocument = {
  name: 'createManualDocument',
  method: 'POST',
  path: '/companies/{companyId}/documents/manual',
  module: 'documents',
  access: 'write',
  idempotencyKey: true,
  params: companyParamsSchema,
  body: manualDocumentRequestSchema,
  response: manualDocumentCreatedSchema,
  status: 201,
  errors: [
    'VALIDATION_FAILED',
    'IDEMPOTENCY_KEY_REQUIRED',
    'IDEMPOTENCY_KEY_REUSED',
    'FORBIDDEN',
    'NOT_FOUND',
    'STORAGE_NOT_CONFIGURED',
  ],
} as const satisfies ApiRoute;
