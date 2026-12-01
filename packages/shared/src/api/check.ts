import type { z } from 'zod';
import { ERROR_STATUS, EVERY_ROUTE_ERRORS, apiErrorSchema, type ErrorCode, isStatusOf } from './errors.ts';
import { type ApiRoute, successStatus } from './route.ts';

// One way an answer breaks the contract of its route: the dotted path of the field ("lines.0.vatRateBp", ADR-001 §11)
// and what is wrong with it.
export interface ContractIssue {
  readonly path: string;
  readonly message: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function join(path: string, key: string | number): string {
  return path === '' ? String(key) : `${path}.${key}`;
}

// The fields of `input` that the schema dropped from its output: fields the schema does not have.
function unknownFields(input: unknown, output: unknown, path: string): ContractIssue[] {
  if (Array.isArray(input) && Array.isArray(output)) {
    return input.flatMap((item, i) => unknownFields(item, output[i], join(path, i)));
  }
  if (isPlainObject(input) && isPlainObject(output)) {
    return Object.keys(input).flatMap((key) =>
      key in output
        ? unknownFields(input[key], output[key], join(path, key))
        : [{ path: join(path, key), message: 'полето го няма в схемата' }],
    );
  }
  return [];
}

// Everything in `value` that does not pass `schema`: a missing or wrong field, and a field the schema does not have.
export function schemaIssues(schema: z.ZodType, value: unknown): ContractIssue[] {
  const result = schema.safeParse(value);
  if (!result.success) {
    return result.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    }));
  }
  return unknownFields(value, result.data, '');
}

// A code the route may answer with: one of its `errors` or one of every route (INV-188 К5).
function isErrorCode(route: ApiRoute, code: string): code is ErrorCode {
  return route.errors.some((c) => c === code) || EVERY_ROUTE_ERRORS.some((c) => c === code);
}

// Everything in an answer that breaks the contract of its route (ADR-002 §8 "Проверка на отговора"): a success by the
// response schema; an error by the error format, with a code the route declares and its status (any 4xx for a code
// of ANY_4XX_ERRORS).
export function responseIssues(route: ApiRoute, status: number, body: unknown): ContractIssue[] {
  if (status === successStatus(route)) return schemaIssues(route.response, body);
  if (status < 400) {
    return [{ path: '', message: `статус ${status}; маршрутът отговаря с ${successStatus(route)} при успех` }];
  }
  const parsed = apiErrorSchema.safeParse(body);
  if (!parsed.success) return schemaIssues(apiErrorSchema, body);
  const { code } = parsed.data.error;
  if (!isErrorCode(route, code)) return [{ path: 'error.code', message: `кодът ${code} не е от грешките на маршрута` }];
  if (!isStatusOf(code, status)) {
    return [{ path: 'error.code', message: `кодът ${code} е със статус ${ERROR_STATUS[code]}, не ${status}` }];
  }
  return schemaIssues(apiErrorSchema, body);
}

// The text of the issues for a failed check: names the route and every field.
export function describeIssues(route: ApiRoute, issues: readonly ContractIssue[]): string {
  const lines = issues.map((i) => `  ${i.path === '' ? '(отговорът)' : i.path}: ${i.message}`);
  return `${route.name} (${route.method} ${route.path}) не отговаря на договора:\n${lines.join('\n')}`;
}
