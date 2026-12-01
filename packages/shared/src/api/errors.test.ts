// INV-188 К5: the codes the M1 api already answers with on every route (UNAUTHENTICATED 401 from the auth guard,
// AUTH_UNAVAILABLE and DATABASE_UNAVAILABLE 503) are codes of the contract, and the check of an answer accepts them for
// every route, as it accepts INTERNAL_ERROR (the review warning on packages/shared/src/api/errors.ts:5 of PR #21).
//
// Decision (the task leaves it to Yoan; the runner does not wait): the proposal written in К5 is taken: "тези кодове да
// влязат в ERROR_CODES, а responseIssues да ги приема за всеки маршрут, както вече приема INTERNAL_ERROR".
// The statuses and messages are those apps/api/src/common/auth/auth.guard.ts:41-62 answers with today.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - `./errors.ts` exports ERROR_CODES and ERROR_STATUS; `./check.ts` exports
//   `responseIssues(route: ApiRoute, status: number, body: unknown): ContractIssue[]` (an empty list: the answer fits).
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { responseIssues } from './check.ts';
import { ERROR_CODES, ERROR_STATUS } from './errors.ts';
import type { ApiRoute } from './route.ts';

// A made-up route that does not list the M1 codes in `errors`.
const listDocuments: ApiRoute = {
  name: 'listDocuments',
  method: 'GET',
  path: '/companies/{companyId}/documents',
  module: 'documents',
  access: 'read',
  idempotencyKey: false,
  params: z.object({ companyId: z.uuid() }),
  response: z.object({ items: z.array(z.object({ id: z.uuid(), number: z.string() })), nextCursor: z.string().nullable() }),
  errors: ['FORBIDDEN', 'NOT_FOUND'],
};

describe('К5: the M1 codes are codes of the contract', () => {
  test('К5: ERROR_CODES has UNAUTHENTICATED, AUTH_UNAVAILABLE and DATABASE_UNAVAILABLE', () => {
    expect([...ERROR_CODES]).toEqual(
      expect.arrayContaining(['UNAUTHENTICATED', 'AUTH_UNAVAILABLE', 'DATABASE_UNAVAILABLE']), // К5
    );
  });

  test('К5: ERROR_STATUS gives 401 for UNAUTHENTICATED and 503 for AUTH_UNAVAILABLE and DATABASE_UNAVAILABLE', () => {
    const status = ERROR_STATUS as Readonly<Record<string, number>>;
    expect(status['UNAUTHENTICATED']).toBe(401); // К5: "в ERROR_STATUS няма 401"; auth.guard.ts:62
    expect(status['AUTH_UNAVAILABLE']).toBe(503); // К5: "(503)"; auth.guard.ts:42
    expect(status['DATABASE_UNAVAILABLE']).toBe(503); // К5: "(503)"; auth.guard.ts:52
  });

  test('К5: responseIssues accepts 401 UNAUTHENTICATED for a route that does not list it', () => {
    // К5: "responseIssues ... отхвърля всеки 401 с „кодът не е от грешките на маршрута“": it must not.
    const body = { error: { code: 'UNAUTHENTICATED', message: 'Нужен е вход' } }; // auth.guard.ts:62
    expect(responseIssues(listDocuments, 401, body)).toEqual([]);
  });

  test('К5: responseIssues accepts 503 AUTH_UNAVAILABLE and DATABASE_UNAVAILABLE for a route that does not list them', () => {
    const auth = { error: { code: 'AUTH_UNAVAILABLE', message: 'Входът не работи в момента. Опитай пак.' } }; // auth.guard.ts:43
    const db = { error: { code: 'DATABASE_UNAVAILABLE', message: 'Базата не отговаря. Опитай пак.' } }; // auth.guard.ts:53
    expect(responseIssues(listDocuments, 503, auth)).toEqual([]); // К5: "Същото важи за AUTH_UNAVAILABLE"
    expect(responseIssues(listDocuments, 503, db)).toEqual([]); // К5: "... и DATABASE_UNAVAILABLE (503)"
  });

  test('К5: responseIssues still rejects a code the route does not list and that is not one of every route', () => {
    // К5: accepted "както вече приема INTERNAL_ERROR", not every code.
    const body = { error: { code: 'PERIOD_LOCKED', message: 'Октомври 2026 е заключен.' } };
    expect(responseIssues(listDocuments, 422, body)).not.toEqual([]);
  });
});
