// INV-106 К9: the request wrapper of services (ADR-001 §11: 401 to the login and back; 409 with details.current).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/services/index.ts exports `apiFetch<T>(url: string, init?: RequestInit): Promise<T>`, the Orval
//   mutator every generated function calls (e2e/contract-foundation.test.mjs checks the generated client calls it), and
//   `ApiError`, which it throws for an error answer, with `code`, `message`, `fields`, `status` and `details` from the
//   error format of ADR-002 §8.
// - `url` is the path Orval gives (`/api/v1/...`); the wrapper puts the address of the api before it and sends it
//   with the global `fetch`.
// - On 401 it sends the browser to the login with the current address in `redirect` (the M1 login,
//   apps/web/src/app/routes/login.tsx: "/login?redirect=<the address opened without login>").
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ApiError } from '../helpers/api-error';
import { apiFetch } from './api-fetch';

const COMPANY_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d';
const DOCUMENT_ID = '0193b7d2-4c1e-7a2b-9d3f-5e6a7b8c9d0e';
const DOCUMENT_PATH = `/api/v1/companies/${COMPANY_ID}/documents/${DOCUMENT_ID}`;

// ADR-001 §11 and ADR-002 §8: 409 VERSION_CONFLICT carries the current record, who and when changed it.
const CURRENT = {
  id: DOCUMENT_ID,
  version: 4,
  number: '0000000151',
  counterpartyName: 'Ястребов ЕООД',
  grossCents: 116000,
  updatedBy: 'Елица Маринова',
  updatedAt: '2026-11-25T12:05:00Z',
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('К9: the request wrapper', () => {
  test('К9: 409 VERSION_CONFLICT becomes an error with code, status 409 and details.current', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(409, {
        error: { code: 'VERSION_CONFLICT', message: 'Документът е променен от Елица Маринова.', details: { current: CURRENT } },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const error: unknown = await apiFetch(DOCUMENT_PATH, {
      method: 'PATCH',
      body: JSON.stringify({ version: 3, documentDate: '2026-10-31' }),
    }).then(
      () => null,
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: 'VERSION_CONFLICT', // К9
      status: 409, // К9
      message: 'Документът е променен от Елица Маринова.', // ADR-001 §14: the message of the api as it is
      details: { current: CURRENT }, // К9: details.current
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('К9: 400 VALIDATION_FAILED gives the field errors in fields', async () => {
    // "Какво правим" т. 4: "грешката като обект с code, message, fields, status"; ADR-001 §11: the field errors.
    const field = { path: 'lines.0.vatRateBp', code: 'INVALID_VAT_RATE', message: 'Ставката не е позволена за това ДДС третиране' };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(400, { error: { code: 'VALIDATION_FAILED', message: 'Има грешки във формата', details: { fields: [field] } } }),
      ),
    );

    const error: unknown = await apiFetch(DOCUMENT_PATH, { method: 'PATCH', body: '{}' }).then(
      () => null,
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'VALIDATION_FAILED', status: 400, message: 'Има грешки във формата', fields: [field] });
  });

  test('К9: 401 sends the browser to the login with the same address to come back to', async () => {
    const here = `/c/${COMPANY_ID}/documents/${DOCUMENT_ID}?status=review&vatPeriod=2026-10`;
    const visited: string[] = [];
    const location = {
      origin: 'http://localhost:5173',
      protocol: 'http:',
      host: 'localhost:5173',
      hostname: 'localhost',
      port: '5173',
      pathname: `/c/${COMPANY_ID}/documents/${DOCUMENT_ID}`,
      search: '?status=review&vatPeriod=2026-10',
      hash: '',
      get href(): string {
        return `http://localhost:5173${here}`;
      },
      set href(value: string) {
        visited.push(value);
      },
      assign: (value: string) => {
        visited.push(value);
      },
      replace: (value: string) => {
        visited.push(value);
      },
    };
    vi.stubGlobal('location', location);
    vi.stubGlobal('window', { location });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(401, { error: { code: 'UNAUTHENTICATED', message: 'Нужен е вход' } })),
    );

    void apiFetch(DOCUMENT_PATH).catch(() => undefined);

    await vi.waitFor(() => expect(visited.length).toBeGreaterThan(0));
    const target = new URL(String(visited[0]), 'http://localhost:5173');
    expect(target.pathname).toBe('/login'); // К9: "праща към входа"
    // К9: "после обратно на същия адрес" (the M1 login goes to `redirect` after the login).
    const back = new URL(String(target.searchParams.get('redirect')), 'http://localhost:5173');
    expect(`${back.pathname}${back.search}`).toBe(here);
  });
});
