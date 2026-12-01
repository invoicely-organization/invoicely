import type { ErrorCode } from '@invoicely/shared';

// An error the api answers with on purpose (ADR-002 §11: "Грешките са AppError с код от shared"): a code of
// ERROR_CODES, the HTTP status, a message in Bulgarian for the user and, when there are, the details (the fields of
// VALIDATION_FAILED, the current record of VERSION_CONFLICT).
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(init: { code: ErrorCode; status: number; message: string; details?: Record<string, unknown> }) {
    super(init.message);
    this.name = 'AppError';
    this.code = init.code;
    this.status = init.status;
    this.details = init.details;
  }
}
