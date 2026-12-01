import { type FieldError, IDEMPOTENCY_KEY_REQUIRED_MESSAGE, VALIDATION_FAILED_MESSAGE } from '@invoicely/shared';
import { HttpResponse } from 'msw';

// What the files of the mocks share: the error answers in the format of ADR-002 §8 and the check of Idempotency-Key.
// A new mock takes them from here instead of writing its own copy.

// The made-up address of Storage (ADR-002 §13): the browser PUTs a file there, not to the api, so the contract check
// (contract.ts) does not look for it in the registry.
export const STORAGE_ORIGIN = 'https://storage.example.supabase.co/';

// An error answer: { "error": { "code", "message", "details"? } }.
export function errorAnswer(status: number, code: string, message: string, details?: Record<string, unknown>) {
  return HttpResponse.json({ error: { code, message, ...(details === undefined ? {} : { details }) } }, { status });
}

// 400 VALIDATION_FAILED with the wrong fields in `details.fields`.
export function validationFailed(fields: readonly FieldError[]) {
  return errorAnswer(400, 'VALIDATION_FAILED', VALIDATION_FAILED_MESSAGE, { fields });
}

// The JSON body of a request; undefined when it has none or it is not JSON (the schema of the route then refuses it).
export async function jsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

// ADR-002 §8: a POST that changes data asks for Idempotency-Key. The answer of a request without it, else null.
export function withoutKey(request: Request) {
  if (request.headers.get('Idempotency-Key')) return null;
  return errorAnswer(400, 'IDEMPOTENCY_KEY_REQUIRED', IDEMPOTENCY_KEY_REQUIRED_MESSAGE);
}
