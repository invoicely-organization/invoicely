import { z } from 'zod';
import { REQUIRED_FIELD_MESSAGE } from './primitives.ts';

// The error codes of the API, an enumeration shared by the api and the web. A new route adds its codes here; there is
// no second list.
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'VERSION_CONFLICT',
  'IDEMPOTENCY_KEY_REQUIRED',
  'IDEMPOTENCY_KEY_REUSED',
  'FORBIDDEN',
  'NOT_FOUND',
  'INTERNAL_ERROR',
  // The auth guard answers with these on every route that needs a login.
  'UNAUTHENTICATED',
  'AUTH_UNAVAILABLE',
  'DATABASE_UNAVAILABLE',
  // The one code of a 4xx of the HTTP layer the contract has no own code for (a wrong method, a body too large, too many
  // requests, any other 4xx); the answer keeps the HTTP status it had.
  'REQUEST_REJECTED',
  // No rate of the source up to the date; the file storage has no key on this server.
  'FX_RATE_NOT_FOUND',
  'STORAGE_NOT_CONFIGURED',
  // The AI is still reading the document; the document is void; the AI limit of the company is reached; AI is
  // turned off.
  'EXTRACTION_IN_PROGRESS',
  'DOCUMENT_VOID',
  'AI_LIMIT_REACHED',
  'AI_OFF',
  // The upload of a document. The first five are field codes, in `details.fields` of VALIDATION_FAILED; the
  // file is not in Storage yet; the file already has a document (with `details.documentId`).
  'UNSUPPORTED_FILE_TYPE',
  'FILE_TOO_LARGE',
  'FILE_EMPTY',
  'DATE_IN_FUTURE',
  'DESCRIPTION_TOO_SHORT',
  'FILE_NOT_UPLOADED',
  'FILE_ALREADY_HAS_DOCUMENT',
  // No such document in the company.
  'DOCUMENT_NOT_FOUND',
  // No such remembered category in the company.
  'MEMORY_NOT_FOUND',
  // Another product of the company has the code.
  'PRODUCT_CODE_EXISTS',
  // The company has records, so its start date does not change.
  'START_DATE_LOCKED',
  // The IBAN is already a bank account of the company; the IBAN and the currency of an account do not change.
  'BANK_ACCOUNT_EXISTS',
  'BANK_ACCOUNT_FIELD_LOCKED',
  // The company has a counterparty with the same ЕИК or VAT number (with `details.existingId`); the
  // counterparty has no VAT number to check in VIES; VIES did not answer in 5 seconds or answered with an error.
  'COUNTERPARTY_EXISTS',
  'VAT_NUMBER_MISSING',
  'VIES_UNAVAILABLE',
  // The token of a new user carries no name (user_metadata.full_name), so he is not created.
  'FULL_NAME_MISSING',
  // The workspace, its members and invitations, and its companies. The ЕИК is already a company of the workspace (with
  // `details.companyId`); the invited one is already a member; the invitation is used, cancelled or expired; a member
  // does not remove himself; the change would leave the workspace without a member with all companies.
  'COMPANY_ALREADY_IN_WORKSPACE',
  'ALREADY_MEMBER',
  'INVITATION_UNAVAILABLE',
  'CANNOT_LEAVE',
  'LAST_ALL_COMPANIES_MEMBER',
  // The sales documents. The document is issued already and is not changed, deleted or issued again; the document is
  // not issued, so it has no PDF; something remains before the draft can be issued (with `details.problems`).
  'ALREADY_ISSUED',
  'NOT_ISSUED',
  'NOT_READY_TO_ISSUE',
  // „Анулирай номера“ for a number that is not a gap of the sequence of the invoices.
  'NUMBER_NOT_A_GAP',
  // „Анулирай“ of an invoice with an issued note; a note asked to a document that is not an invoice; an invoice asked
  // by a document that is not a proforma; a new document asked in the place of one that is not void, or of a void
  // invoice that fills a gap.
  'HAS_ISSUED_NOTE',
  'NOT_AN_INVOICE',
  'NOT_A_PROFORMA',
  'NOT_VOID',
  'FILLS_GAP',
  'ALREADY_REPLACED',
  // „КИ“ to an invoice its credit notes took in full (ЗДДС чл. 115); „Фактура по нея“ of a proforma its invoices carry
  // in full, or while an invoice by it is still a draft.
  'FULLY_CREDITED',
  'FULLY_INVOICED',
  'HAS_DRAFT',
  // The document has no UBL file: a proforma, or a document EN 16931 cannot hold (the message says why).
  'NO_UBL',
  // The expense is being scanned, confirmed or rejected: only one that awaits a confirmation is changed.
  'EXPENSE_NOT_AWAITING_CONFIRMATION',
  // The expense has an error: it is confirmed only once every error is fixed (the message names the first one).
  'EXPENSE_HAS_ERRORS',
  // „Върни за проверка“ of an expense that is not rejected, or „Поправи“ of one that is not confirmed.
  'EXPENSE_NOT_REOPENED',
  // The expense was confirmed at some time: it is never deleted or moved to another company.
  'EXPENSE_WAS_CONFIRMED',
  // The expense is moved only into the company its document names as the recipient, with an access of the person.
  'EXPENSE_NOT_MOVED',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

// The HTTP status of each code. A code of ANY_4XX_ERRORS answers with any 4xx; its entry
// here is only the status it has when nothing else gives one.
export const ERROR_STATUS: Readonly<Record<ErrorCode, number>> = {
  VALIDATION_FAILED: 400,
  UNSUPPORTED_FILE_TYPE: 400,
  FILE_TOO_LARGE: 400,
  FILE_EMPTY: 400,
  DATE_IN_FUTURE: 400,
  DESCRIPTION_TOO_SHORT: 400,
  IDEMPOTENCY_KEY_REQUIRED: 400,
  REQUEST_REJECTED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  FX_RATE_NOT_FOUND: 404,
  DOCUMENT_NOT_FOUND: 404,
  MEMORY_NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  EXTRACTION_IN_PROGRESS: 409,
  FILE_ALREADY_HAS_DOCUMENT: 409,
  PRODUCT_CODE_EXISTS: 409,
  BANK_ACCOUNT_EXISTS: 409,
  COUNTERPARTY_EXISTS: 409,
  COMPANY_ALREADY_IN_WORKSPACE: 409,
  ALREADY_MEMBER: 409,
  INVITATION_UNAVAILABLE: 409,
  CANNOT_LEAVE: 409,
  LAST_ALL_COMPANIES_MEMBER: 409,
  ALREADY_ISSUED: 409,
  NOT_ISSUED: 409,
  EXPENSE_NOT_AWAITING_CONFIRMATION: 409,
  EXPENSE_HAS_ERRORS: 409,
  EXPENSE_NOT_REOPENED: 409,
  EXPENSE_WAS_CONFIRMED: 409,
  EXPENSE_NOT_MOVED: 409,
  DOCUMENT_VOID: 422,
  AI_LIMIT_REACHED: 422,
  AI_OFF: 422,
  FILE_NOT_UPLOADED: 422,
  START_DATE_LOCKED: 422,
  BANK_ACCOUNT_FIELD_LOCKED: 422,
  VAT_NUMBER_MISSING: 422,
  FULL_NAME_MISSING: 422,
  NOT_READY_TO_ISSUE: 422,
  NUMBER_NOT_A_GAP: 422,
  HAS_ISSUED_NOTE: 422,
  NOT_AN_INVOICE: 422,
  NOT_A_PROFORMA: 422,
  NOT_VOID: 422,
  FILLS_GAP: 422,
  ALREADY_REPLACED: 422,
  FULLY_CREDITED: 422,
  FULLY_INVOICED: 422,
  HAS_DRAFT: 422,
  NO_UBL: 422,
  INTERNAL_ERROR: 500,
  AUTH_UNAVAILABLE: 503,
  DATABASE_UNAVAILABLE: 503,
  STORAGE_NOT_CONFIGURED: 503,
  VIES_UNAVAILABLE: 503,
};

// The codes every route may answer with, whatever its `errors` say: the login, the database and an unknown error. The check of an answer accepts them and OpenAPI describes them on every route.
export const EVERY_ROUTE_ERRORS: readonly ErrorCode[] = [
  'UNAUTHENTICATED',
  'AUTH_UNAVAILABLE',
  'DATABASE_UNAVAILABLE',
  'INTERNAL_ERROR',
  'REQUEST_REJECTED',
];

// The codes of a route that asks for Idempotency-Key: no key; the same key with
// another body.
export const IDEMPOTENCY_ERRORS = [
  'IDEMPOTENCY_KEY_REQUIRED',
  'IDEMPOTENCY_KEY_REUSED',
] as const satisfies readonly ErrorCode[];

// The codes that keep the 4xx of the HTTP layer: the check accepts them with every 4xx, and OpenAPI
// describes them under the range key "4XX".
export const ANY_4XX_ERRORS: readonly ErrorCode[] = ['REQUEST_REJECTED'];

// Whether `code` may answer with `status`: its own status, or any 4xx for a code of ANY_4XX_ERRORS.
export function isStatusOf(code: ErrorCode, status: number): boolean {
  if (ANY_4XX_ERRORS.includes(code)) return status >= 400 && status < 500;
  return ERROR_STATUS[code] === status;
}

// The message of VALIDATION_FAILED, of an unknown error (no details out) and of UNAUTHENTICATED (every 401 of the
// api).
export const VALIDATION_FAILED_MESSAGE = 'Има грешки във формата';
export const INTERNAL_ERROR_MESSAGE = 'Нещо се обърка при нас. Опитай пак след малко.';
export const UNAUTHENTICATED_MESSAGE = 'Нужен е вход';
// IDEMPOTENCY_KEY_REQUIRED (400): a POST that changes data came without the header.
export const IDEMPOTENCY_KEY_REQUIRED_MESSAGE = 'Липсва заглавката Idempotency-Key';
// STORAGE_NOT_CONFIGURED (503): the api has no Storage set up; a possible answer of every route of the files.
export const STORAGE_NOT_CONFIGURED_MESSAGE = 'Файловете не са настроени. Опитай по-късно.';

// One wrong field of a form: `path` is the dotted name of the field, e.g. "lines.0.vatRateBp".
export const fieldErrorSchema = z.object({
  path: z.string(),
  code: z.string(),
  message: z.string(),
});
export type FieldError = z.infer<typeof fieldErrorSchema>;

function valueAt(input: unknown, path: readonly PropertyKey[]): unknown {
  return path.reduce<unknown>((v, key) => (v !== null && typeof v === 'object' ? Reflect.get(v, key) : undefined), input);
}

// Is the field at `path` of `schema` required, that is, does its own schema refuse a missing value? A path the walk
// cannot follow (a union, a record) answers false.
function isRequiredAt(schema: z.ZodType, path: readonly PropertyKey[]): boolean {
  let at: unknown = schema;
  for (const key of path) {
    while (at instanceof z.ZodOptional || at instanceof z.ZodNullable || at instanceof z.ZodDefault) at = at.unwrap();
    if (at instanceof z.ZodObject) at = Reflect.get(at.shape, key);
    else if (at instanceof z.ZodArray) at = at.element;
    else return false;
  }
  return at instanceof z.ZodType && !at.safeParse(undefined).success;
}

// The field errors of a failed parse of `input` by `schema`, for `details.fields`: the code of the contract that a
// check gives in `params.code` (UNSUPPORTED_FILE_TYPE, ...); REQUIRED with „Задължително поле“ for a required field
// that is missing, null or blank in `input`; else the code of zod, as the validation pipe of the api gives it.
export function fieldErrorsOf(schema: z.ZodType, issues: readonly z.core.$ZodIssue[], input: unknown): FieldError[] {
  return issues.map((issue) => {
    const path = issue.path.map(String).join('.');
    const params: unknown = 'params' in issue ? issue.params : undefined;
    const own = params !== null && typeof params === 'object' && 'code' in params ? params.code : undefined;
    if (typeof own === 'string') return { path, code: own, message: issue.message };
    const value = valueAt(input, issue.path);
    const empty = value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
    // A missing key is refused only for a required field; null and blank also for an optional one, so ask the schema.
    if (empty && (value === undefined || isRequiredAt(schema, issue.path))) {
      return { path, code: 'REQUIRED', message: REQUIRED_FIELD_MESSAGE };
    }
    return { path, code: issue.code, message: issue.message };
  });
}

// The body of every error answer: { "error": { "code", "message", "details"? } }. `code` is a string, not
// the enum: a client shows the message of a code it does not know yet as it is.
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;
