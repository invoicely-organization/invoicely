// INV-188 К5: OpenAPI describes the answers every route may give because of login and the database: 401
// (UNAUTHENTICATED) and 503 (AUTH_UNAVAILABLE, DATABASE_UNAVAILABLE), in the error format of the contract (the review
// warning on packages/shared/src/api/errors.ts:5 of PR #21: "а OpenAPI не описва 401. Същото важи за AUTH_UNAVAILABLE и
// DATABASE_UNAVAILABLE (503)").
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - `./openapi.ts` exports `buildOpenApi(routes: readonly ApiRoute[])`, the OpenAPI 3 document of the registry, with
//   every path under /api/v1 and the error body as the schema component `ApiError` (packages/shared/openapi.json).
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import type { ApiRoute } from '../src/api/route.ts';
import { buildOpenApi } from './openapi.ts';

const companyParams = z.object({ companyId: z.uuid() });
const documentInput = z.object({ number: z.string().regex(/^\d{10}$/), counterpartyEik: z.string().regex(/^\d{9}$/) });

// Made-up routes: a read and a write, neither lists the M1 codes in `errors`.
const routes: ApiRoute[] = [
  {
    name: 'listDocuments', method: 'GET', path: '/companies/{companyId}/documents', module: 'documents',
    access: 'read', idempotencyKey: false, params: companyParams,
    response: z.object({ items: z.array(z.object({ id: z.uuid() })), nextCursor: z.string().nullable() }),
    errors: ['FORBIDDEN', 'NOT_FOUND'],
  },
  {
    name: 'createDocument', method: 'POST', path: '/companies/{companyId}/documents', module: 'documents',
    access: 'write', idempotencyKey: true, params: companyParams, body: documentInput,
    response: z.object({ id: z.uuid() }),
    errors: ['VALIDATION_FAILED', 'IDEMPOTENCY_KEY_REQUIRED', 'PERIOD_LOCKED', 'FORBIDDEN'],
  },
];

type Operation = { responses?: Record<string, unknown> };

function operation(path: string, method: 'get' | 'post'): Operation {
  const doc = buildOpenApi(routes) as { paths?: Record<string, Record<string, Operation>> };
  const op = doc.paths?.[path]?.[method];
  expect(op, `no ${method.toUpperCase()} ${path} in the OpenAPI document`).toBeDefined();
  return op ?? {};
}

describe('К5: OpenAPI describes 401 and 503 on every route', () => {
  test.each([
    ['/api/v1/companies/{companyId}/documents', 'get'],
    ['/api/v1/companies/{companyId}/documents', 'post'],
  ] as const)('К5: %s %s has a 401 and a 503 answer with the ApiError body', (path, method) => {
    const responses = operation(path, method).responses ?? {};
    expect(Object.keys(responses)).toEqual(expect.arrayContaining(['401', '503'])); // К5: "OpenAPI не описва 401 ... (503)"
    expect(JSON.stringify(responses['401'])).toContain('ApiError'); // ADR-002 §8: the error format of the contract
    expect(JSON.stringify(responses['503'])).toContain('ApiError'); // ADR-002 §8
  });
});
