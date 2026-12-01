import { createZodValidationPipe } from 'nestjs-zod';
import type { FieldError } from '@invoicely/shared';
import { AppError } from '../errors/index.js';

// К5: the message of VALIDATION_FAILED.
const VALIDATION_FAILED_MESSAGE = 'Има грешки във формата';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// The issues of a ZodError as the field errors of the contract. Read by shape, so a schema of another copy of zod
// gives the same answer.
function fieldErrors(error: unknown): FieldError[] {
  const issues = isRecord(error) && Array.isArray(error['issues']) ? error['issues'] : [];
  return issues.flatMap((issue: unknown) => {
    if (!isRecord(issue) || !Array.isArray(issue['path'])) return [];
    return [{ path: issue['path'].map(String).join('.'), code: String(issue['code']), message: String(issue['message']) }];
  });
}

function validationFailed(error: unknown): AppError {
  const fields = fieldErrors(error);
  return new AppError({ code: 'VALIDATION_FAILED', status: 400, message: VALIDATION_FAILED_MESSAGE, details: { fields } });
}

// The check of the input with a schema of the registry (ADR-002 "Решени въпроси" т. 1, through nestjs-zod):
// `@Body(new ZodValidationPipe(route.body))`. A failure is 400 VALIDATION_FAILED with every wrong field in
// details.fields ({ path, code, message }; `path` is the dotted name of the field, ADR-001 §11).
export const ZodValidationPipe = createZodValidationPipe({ createValidationException: validationFailed });
