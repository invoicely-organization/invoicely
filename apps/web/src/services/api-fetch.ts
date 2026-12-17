import { apiBaseUrl } from '../config';
import { ApiError } from '../helpers/api-error';
import { accessToken } from '../helpers/auth/auth';

// The error type of the generated hooks: Orval reads `ErrorType` from the file of its mutator. Whatever error body the
// route declares, apiFetch throws it as ApiError.
export type ErrorType<Body = unknown> = Body extends unknown ? ApiError : never;

// A network failure, an answer that is not JSON or that has no error of the contract.
const UNKNOWN_CODE = 'INTERNAL_ERROR';
const UNKNOWN_MESSAGE = 'Сървърът не отговори както трябва. Опитай пак.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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

// 401 goes to the login and, after it, back to the same address (the login reads `redirect`).
function toLogin(): void {
  const { pathname, search, hash } = window.location;
  if (pathname === '/login') return;
  window.location.assign(`/login?redirect=${encodeURIComponent(`${pathname}${search}${hash}`)}`);
}

// The request wrapper: the Orval mutator every generated function calls, and the only way to the api.
// `url` is the path of the contract ("/api/v1/..."); the wrapper puts the address of the api before it and the token
// of helpers/auth in the request. A success gives the body; an error answer throws ApiError.
export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  // A form with a file (FormData) names its own content type, with the boundary of its parts: the browser sets it.
  if (init.body !== undefined && init.body !== null && !(init.body instanceof FormData) && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  const token = await accessToken();
  if (token !== null) headers.set('authorization', `Bearer ${token}`);

  const res = await fetch(`${apiBaseUrl}${url}`, { ...init, headers });
  const body = await readBody(res);
  if (res.status === 401) toLogin();
  if (!res.ok) throw errorFrom(res.status, body);
  // The body of a success is the type the generated function names for the route: the api checks every answer by
  // the schema of its route, so the wrapper trusts it here.
  return body as T;
}
