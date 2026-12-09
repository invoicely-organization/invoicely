import { z } from 'zod';
import { REQUIRED_FIELD_MESSAGE } from './primitives.ts';

// The error codes of the API (ADR-002 §8 "Грешки": "кодовете са изброими стойности в shared"). A "Договор" task adds
// the codes of its routes here; there is no second list.
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'VERSION_CONFLICT',
  'IDEMPOTENCY_KEY_REQUIRED',
  'IDEMPOTENCY_KEY_REUSED',
  'PERIOD_LOCKED',
  'FORBIDDEN',
  'NOT_FOUND',
  'INTERNAL_ERROR',
  // M1: the auth guard answers with these on every route that needs a login (INV-188 К5).
  'UNAUTHENTICATED',
  'AUTH_UNAVAILABLE',
  'DATABASE_UNAVAILABLE',
  // The one code of a 4xx of the HTTP layer the contract has no own code for (a wrong method, a body too large, too many
  // requests, any other 4xx); the answer keeps the HTTP status it had (INV-188 К1, INV-193 К1).
  'REQUEST_REJECTED',
  // INV-115: no rate of the source up to the date; the file storage has no key on this server.
  'FX_RATE_NOT_FOUND',
  'STORAGE_NOT_CONFIGURED',
  // INV-104: the codes several tasks of M3 share. A document with an open blocking finding is not booked; the AI is
  // still reading the document; the document is void; the AI limit of the company is reached; AI is turned off.
  'DOCUMENT_HAS_BLOCKING_FINDING',
  'EXTRACTION_IN_PROGRESS',
  'DOCUMENT_VOID',
  'AI_LIMIT_REACHED',
  'AI_OFF',
  // INV-160: the start number of a sequence is set once, above every known number, and before the first issue.
  'START_NUMBER_ALREADY_SET',
  'START_NUMBER_TOO_LOW',
  'START_NUMBER_REQUIRED',
  // INV-226: the number written in an invoice is not after the last issued one (ADR-009 §4).
  'NUMBER_NOT_AFTER_LAST',
  // INV-133: the upload of a document. The first five are field codes, in `details.fields` of VALIDATION_FAILED; the
  // file is not in Storage yet; the file already has a document (with `details.documentId`).
  'UNSUPPORTED_FILE_TYPE',
  'FILE_TOO_LARGE',
  'FILE_EMPTY',
  'DATE_IN_FUTURE',
  'DESCRIPTION_TOO_SHORT',
  'FILE_NOT_UPLOADED',
  'FILE_ALREADY_HAS_DOCUMENT',
  // INV-116: no such document in the company.
  'DOCUMENT_NOT_FOUND',
  // INV-135: no such remembered category in the company.
  'MEMORY_NOT_FOUND',
  // INV-150: another product of the company has the code.
  'PRODUCT_CODE_EXISTS',
  // INV-83: the company has records, so its start date does not change (ADR-005 §1, ADR-002 §9).
  'START_DATE_LOCKED',
  // INV-92: the IBAN is already a bank account of the company; the IBAN and the currency of an account do not change.
  'BANK_ACCOUNT_EXISTS',
  'BANK_ACCOUNT_FIELD_LOCKED',
  // INV-87: the move of a company into another workspace (ADR-004 S12; ADR-002 §9). The company has a pending request
  // already; the request is not pending any more (accepted, declined or cancelled meanwhile); the company has an
  // operation queued or running; the other workspace has a company with the same ЕИК.
  'TRANSFER_ALREADY_PENDING',
  'TRANSFER_NOT_PENDING',
  'COMPANY_HAS_RUNNING_JOBS',
  'EIK_ALREADY_IN_WORKSPACE',
  // INV-132: the company has a counterparty with the same ЕИК or VAT number (with `details.existingId`); the
  // counterparty has no VAT number to check in VIES; VIES did not answer in 5 seconds or answered with an error.
  'COUNTERPARTY_EXISTS',
  'VAT_NUMBER_MISSING',
  'VIES_UNAVAILABLE',
  // INV-222: the codes of the routes of the first stage, as the api answers with them since M1. The ЕИК is already a
  // company of the workspace (with `details.companyId`); the invited one is already in the team; he works in another
  // workspace; the invitation is used, cancelled or expired; the last member, or the creator with other members, does
  // not leave.
  'COMPANY_ALREADY_IN_WORKSPACE',
  'ALREADY_MEMBER',
  'ALREADY_IN_WORKSPACE',
  'INVITATION_UNAVAILABLE',
  'CANNOT_LEAVE',
  // INV-219: the issued invoices (ADR-009). The invoice is issued already and is not changed or issued again; the
  // document is not issued, so it has no PDF; the date of issue is before the one of the last number of the sequence;
  // the counterparty or the company lacks data an invoice carries (with `details.missingFields`).
  'ALREADY_ISSUED',
  'NOT_ISSUED',
  'INVOICE_DATE_OUT_OF_ORDER',
  'COUNTERPARTY_DATA_MISSING',
  'ISSUER_DATA_MISSING',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

// The HTTP status of each code (ADR-002 §8 "HTTP кодове"). A code of ANY_4XX_ERRORS answers with any 4xx; its entry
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
  START_NUMBER_ALREADY_SET: 409,
  FILE_ALREADY_HAS_DOCUMENT: 409,
  PRODUCT_CODE_EXISTS: 409,
  BANK_ACCOUNT_EXISTS: 409,
  TRANSFER_ALREADY_PENDING: 409,
  TRANSFER_NOT_PENDING: 409,
  COMPANY_HAS_RUNNING_JOBS: 409,
  EIK_ALREADY_IN_WORKSPACE: 409,
  COUNTERPARTY_EXISTS: 409,
  COMPANY_ALREADY_IN_WORKSPACE: 409,
  ALREADY_MEMBER: 409,
  ALREADY_IN_WORKSPACE: 409,
  INVITATION_UNAVAILABLE: 409,
  CANNOT_LEAVE: 409,
  ALREADY_ISSUED: 409,
  NOT_ISSUED: 409,
  PERIOD_LOCKED: 422,
  DOCUMENT_HAS_BLOCKING_FINDING: 422,
  DOCUMENT_VOID: 422,
  AI_LIMIT_REACHED: 422,
  AI_OFF: 422,
  START_NUMBER_TOO_LOW: 422,
  START_NUMBER_REQUIRED: 422,
  NUMBER_NOT_AFTER_LAST: 422,
  FILE_NOT_UPLOADED: 422,
  START_DATE_LOCKED: 422,
  BANK_ACCOUNT_FIELD_LOCKED: 422,
  VAT_NUMBER_MISSING: 422,
  INVOICE_DATE_OUT_OF_ORDER: 422,
  COUNTERPARTY_DATA_MISSING: 422,
  ISSUER_DATA_MISSING: 422,
  INTERNAL_ERROR: 500,
  AUTH_UNAVAILABLE: 503,
  DATABASE_UNAVAILABLE: 503,
  STORAGE_NOT_CONFIGURED: 503,
  VIES_UNAVAILABLE: 503,
};

// The codes every route may answer with, whatever its `errors` say: the login and the database of M1 and an unknown
// error (INV-188 К5). The check of an answer accepts them and OpenAPI describes them on every route.
export const EVERY_ROUTE_ERRORS: readonly ErrorCode[] = [
  'UNAUTHENTICATED',
  'AUTH_UNAVAILABLE',
  'DATABASE_UNAVAILABLE',
  'INTERNAL_ERROR',
  'REQUEST_REJECTED',
];

// The codes of a route that asks for Idempotency-Key (ADR-002 §8 "Ключ за повторение"): no key; the same key with
// another body.
export const IDEMPOTENCY_ERRORS = [
  'IDEMPOTENCY_KEY_REQUIRED',
  'IDEMPOTENCY_KEY_REUSED',
] as const satisfies readonly ErrorCode[];

// The codes that keep the 4xx of the HTTP layer (INV-193 К2): the check accepts them with every 4xx, and OpenAPI
// describes them under the range key "4XX".
export const ANY_4XX_ERRORS: readonly ErrorCode[] = ['REQUEST_REJECTED'];

// Whether `code` may answer with `status`: its own status, or any 4xx for a code of ANY_4XX_ERRORS.
export function isStatusOf(code: ErrorCode, status: number): boolean {
  if (ANY_4XX_ERRORS.includes(code)) return status >= 400 && status < 500;
  return ERROR_STATUS[code] === status;
}

// The message of VALIDATION_FAILED (К5), of an unknown error (К6: no details out) and of UNAUTHENTICATED (every 401
// of the api, INV-193 К3).
export const VALIDATION_FAILED_MESSAGE = 'Има грешки във формата';
export const INTERNAL_ERROR_MESSAGE = 'Нещо се обърка при нас. Опитай пак след малко.';
export const UNAUTHENTICATED_MESSAGE = 'Нужен е вход';
// IDEMPOTENCY_KEY_REQUIRED (400): a POST that changes data came without the header (ADR-002 §8).
export const IDEMPOTENCY_KEY_REQUIRED_MESSAGE = 'Липсва заглавката Idempotency-Key';
// STORAGE_NOT_CONFIGURED (503): the api has no Storage set up; a possible answer of every route of the files.
export const STORAGE_NOT_CONFIGURED_MESSAGE = 'Файловете не са настроени. Опитай по-късно.';

// One wrong field of a form (ADR-001 §11): `path` is the dotted name of the field, e.g. "lines.0.vatRateBp".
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

// The body of every error answer (ADR-002 §8): { "error": { "code", "message", "details"? } }. `code` is a string, not
// the enum: a client shows the message of a code it does not know yet as it is.
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;
