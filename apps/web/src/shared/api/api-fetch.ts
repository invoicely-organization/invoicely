import type { FieldError } from '@invoicely/shared';
import { apiBaseUrl } from '../../config';
import { accessToken } from '../auth';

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

// The error type of the generated hooks: Orval reads `ErrorType` from the file of its mutator. Whatever error body the
// route declares, apiFetch throws it as ApiError.
export type ErrorType<Body = unknown> = Body extends unknown ? ApiError : never;

// A network failure, an answer that is not JSON or that has no error of the contract.
const UNKNOWN_CODE = 'INTERNAL_ERROR';
const UNKNOWN_MESSAGE = 'Сървърът не отговори както трябва. Опитай пак.';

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

function errorFrom(status: number, body: unknown): ApiError {
  const error = isRecord(body) ? body['error'] : undefined;
  if (isRecord(error) && typeof error['code'] === 'string' && typeof error['message'] === 'string') {
    const details = isRecord(error['details']) ? error['details'] : undefined;
    return new ApiError({ code: error['code'], message: error['message'], status, ...(details ? { details } : {}) });
  }
  return new ApiError({ code: UNKNOWN_CODE, message: UNKNOWN_MESSAGE, status });
}

async function readBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (text === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// ADR-001 §11: 401 goes to the login and, after it, back to the same address (the M1 login reads `redirect`).
function toLogin(): void {
  const { pathname, search, hash } = window.location;
  if (pathname === '/login') return;
  window.location.assign(`/login?redirect=${encodeURIComponent(`${pathname}${search}${hash}`)}`);
}

// The request wrapper: the Orval mutator every generated function calls, and the only way to the api (ADR-001 §2).
// `url` is the path of the contract ("/api/v1/..."); the wrapper puts the address of the api before it and the token
// of shared/auth in the request. A success gives the body; an error answer throws ApiError.
export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  if (init.body !== undefined && init.body !== null && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  const token = await accessToken();
  if (token !== null) headers.set('authorization', `Bearer ${token}`);

  const res = await fetch(`${apiBaseUrl}${url}`, { ...init, headers });
  const body = await readBody(res);
  if (res.status === 401) toLogin();
  if (!res.ok) throw errorFrom(res.status, body);
  // The body of a success is the type the generated function names for the route: the api checks every answer by
  // the schema of its route (ADR-002 §8), so the wrapper trusts it here.
  return body as T;
}
