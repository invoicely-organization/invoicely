import { z } from 'zod';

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
  // INV-115: no rate of the source up to the date; the file storage has no key on this server.
  'FX_RATE_NOT_FOUND',
  'STORAGE_NOT_CONFIGURED',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

// The HTTP status of each code (ADR-002 §8 "HTTP кодове").
export const ERROR_STATUS: Readonly<Record<ErrorCode, number>> = {
  VALIDATION_FAILED: 400,
  IDEMPOTENCY_KEY_REQUIRED: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  FX_RATE_NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  PERIOD_LOCKED: 422,
  INTERNAL_ERROR: 500,
  STORAGE_NOT_CONFIGURED: 503,
};

// The message of VALIDATION_FAILED (К5) and of an unknown error (К6: no details out).
export const VALIDATION_FAILED_MESSAGE = 'Има грешки във формата';
export const INTERNAL_ERROR_MESSAGE = 'Нещо се обърка при нас. Опитай пак след малко.';

// One wrong field of a form (ADR-001 §11): `path` is the dotted name of the field, e.g. "lines.0.vatRateBp".
export const fieldErrorSchema = z.object({
  path: z.string(),
  code: z.string(),
  message: z.string(),
});
export type FieldError = z.infer<typeof fieldErrorSchema>;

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
