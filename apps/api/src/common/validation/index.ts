import type { PipeTransform } from '@nestjs/common';
import { VALIDATION_FAILED_MESSAGE, fieldErrorsOf } from '@invoicely/shared';
import type { z } from 'zod';
import { AppError } from '../errors/index.js';

// 400 VALIDATION_FAILED for `input` that `schema` refused (ADR-002 §8): every wrong field in details.fields
// ({ path, code, message }; `path` is the dotted name of the field, ADR-001 §11), made by `fieldErrorsOf` of the
// contract, the function the mocks of the web answer with: the code a check of the contract gives (INVALID_EIK,
// INVALID_IBAN, ...), REQUIRED with „Задължително поле“ for a missing required field, else the code of zod. A service
// that checks a value itself answers with it too (the counterparty after a PATCH, INV-143).
export function validationFailedOf(schema: z.ZodType, error: z.ZodError, input: unknown): AppError {
  const fields = fieldErrorsOf(schema, error.issues, input);
  return new AppError({ code: 'VALIDATION_FAILED', status: 400, message: VALIDATION_FAILED_MESSAGE, details: { fields } });
}

// The check of the input with a schema of the registry (ADR-002 "Решени въпроси" т. 1: the zod schemas of the
// contract; the Agent notes of INV-106 allow nestjs-zod's pipe or a thin own one, and the pipe of nestjs-zod gives its
// error without the input, which `fieldErrorsOf` needs): `@Body(new ZodValidationPipe(route.body))`. The value that goes
// on is the output of the schema; a failure is `validationFailedOf`, so the api and the mocks answer a wrong form alike
// (INV-143).
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: z.ZodType) {}

  transform(value: unknown): unknown {
    const parsed = this.schema.safeParse(value);
    if (!parsed.success) throw validationFailedOf(this.schema, parsed.error, value);
    return parsed.data;
  }
}
