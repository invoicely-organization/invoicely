import type { FieldError } from '@invoicely/shared';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fieldErrors(value: unknown): FieldError[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((f: unknown) =>
    isRecord(f) && typeof f['path'] === 'string' && typeof f['code'] === 'string' && typeof f['message'] === 'string'
      ? [{ path: f['path'], code: f['code'], message: f['message'] }]
      : [],
  );
}

// The error answer of the api as an object (ADR-002 §8 "Грешки"): `code` and the Bulgarian `message` as the api gave
// them, the field errors of VALIDATION_FAILED in `fields`, the HTTP `status` and the rest in `details` (409
// VERSION_CONFLICT: `details.current`, the record as it is now).
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly fields: readonly FieldError[];
  readonly details: Readonly<Record<string, unknown>>;

  constructor(init: { code: string; message: string; status: number; details?: Record<string, unknown> }) {
    super(init.message);
    this.name = 'ApiError';
    this.code = init.code;
    this.status = init.status;
    this.details = init.details ?? {};
    this.fields = fieldErrors(this.details['fields']);
  }
}
