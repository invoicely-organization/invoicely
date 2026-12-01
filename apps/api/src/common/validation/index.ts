import { createZodValidationPipe } from 'nestjs-zod';
import { type FieldError, VALIDATION_FAILED_MESSAGE, fieldErrorsOf } from '@invoicely/shared';
import type { z } from 'zod';
import { AppError } from '../errors/index.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// The issues of a ZodError as the field errors of the contract. Read by shape, so a schema of another copy of zod
// gives the same answer. The code is the one of the contract when the check gives it in `params.code` (INVALID_EIK,
// INVALID_IBAN, ...: the codes the mocks of the web answer with, `fieldErrorsOf` of packages/shared), else the code of
// zod.
function fieldErrors(error: unknown): FieldError[] {
  const issues = isRecord(error) && Array.isArray(error['issues']) ? error['issues'] : [];
  return issues.flatMap((issue: unknown) => {
    if (!isRecord(issue) || !Array.isArray(issue['path'])) return [];
    const params = issue['params'];
    const own = isRecord(params) && typeof params['code'] === 'string' ? params['code'] : undefined;
    return [{ path: issue['path'].map(String).join('.'), code: own ?? String(issue['code']), message: String(issue['message']) }];
  });
}

function validationFailed(error: unknown): AppError {
  return validationFailedWith(fieldErrors(error));
}

function validationFailedWith(fields: readonly FieldError[]): AppError {
  return new AppError({ code: 'VALIDATION_FAILED', status: 400, message: VALIDATION_FAILED_MESSAGE, details: { fields } });
}

// 400 VALIDATION_FAILED for a value a service checks itself with a schema of the contract, as the mocks of the web do
// (`fieldErrorsOf`): the record after a PATCH, checked by the schema of the creation (INV-132 `counterpartyAfterChanges`).
export function validationFailedOf(schema: z.ZodType, error: z.ZodError, input: unknown): AppError {
  return validationFailedWith(fieldErrorsOf(schema, error.issues, input));
}

// The check of the input with a schema of the registry (ADR-002 "Решени въпроси" т. 1, through nestjs-zod):
// `@Body(new ZodValidationPipe(route.body))`. A failure is 400 VALIDATION_FAILED with every wrong field in
// details.fields ({ path, code, message }; `path` is the dotted name of the field, ADR-001 §11).
export const ZodValidationPipe = createZodValidationPipe({ createValidationException: validationFailed });
