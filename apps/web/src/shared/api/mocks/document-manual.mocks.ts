import {
  DATE_IN_FUTURE_MESSAGE,
  DESCRIPTION_TOO_SHORT_MESSAGE,
  type FieldError,
  type ManualDocumentCreated,
  VALIDATION_FAILED_MESSAGE,
  fieldErrorsOf,
  manualDocumentRequestSchema,
} from '@invoicely/shared';
import { http, HttpResponse, type HttpHandler } from 'msw';

// The mock of POST /documents/manual (INV-133): an expense without a document. Without settings it checks the body by
// the schema of the registry and answers 201 with a new documentId; a test picks a variant by name from
// `documentManualVariants` and puts it in front of the common list (`mockServer.use(...variant)`).

const MANUAL = '*/api/v1/companies/:companyId/documents/manual';

function errorAnswer(status: number, code: string, message: string, details?: Record<string, unknown>) {
  return HttpResponse.json({ error: { code, message, ...(details === undefined ? {} : { details }) } }, { status });
}

function validationFailed(fields: readonly FieldError[]) {
  return errorAnswer(400, 'VALIDATION_FAILED', VALIDATION_FAILED_MESSAGE, { fields });
}

// ADR-002 §8: the POST asks for Idempotency-Key.
function withoutKey(request: Request) {
  if (request.headers.get('Idempotency-Key')) return null;
  return errorAnswer(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Липсва ключ за повторение (Idempotency-Key)');
}

function fieldError(field: FieldError) {
  return http.post(MANUAL, ({ request }) => withoutKey(request) ?? validationFailed([field]));
}

export const documentManualHandlers: readonly HttpHandler[] = [
  http.post(MANUAL, async ({ request }) => {
    const missing = withoutKey(request);
    if (missing !== null) return missing;
    const body: unknown = await request.json().catch(() => null);
    const input = manualDocumentRequestSchema.safeParse(body);
    if (!input.success) return validationFailed(fieldErrorsOf(input.error));
    const answer: ManualDocumentCreated = { documentId: crypto.randomUUID() };
    return HttpResponse.json(answer, { status: 201 });
  }),
];

// The variants by name (К8).
export const documentManualVariants: Readonly<Record<string, readonly HttpHandler[]>> = {
  'description-too-short': [
    fieldError({ path: 'description', code: 'DESCRIPTION_TOO_SHORT', message: DESCRIPTION_TOO_SHORT_MESSAGE }),
  ],
  'date-in-future': [fieldError({ path: 'issueDate', code: 'DATE_IN_FUTURE', message: DATE_IN_FUTURE_MESSAGE })],
};
