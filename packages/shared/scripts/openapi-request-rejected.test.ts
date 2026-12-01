// INV-193 К2: OpenAPI describes REQUEST_REJECTED, the code the api answers a 4xx of the HTTP layer with (405, 413, 429,
// any other 4xx), on every route (the review warning on packages/shared/src/api/errors.ts:29 of PR #24: "а OpenAPI не го
// описва").
//
// Decision: the code answers with any 4xx (see src/api/request-rejected.test.ts), so OpenAPI names it under the range
// key "4XX". OpenAPI 3.1.0, Responses Object: "To define a range of response codes, this field MAY contain the uppercase
// wildcard character X ... 4XX" (https://spec.openapis.org/oas/v3.1.0.html#responses-object, read 01.12.2026).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - `./openapi.ts` exports `buildOpenApi(routes: readonly ApiRoute[])`; an error response has a `description` with the
//   codes it covers and the schema `#/components/schemas/ApiError`, as for the codes of INV-188 К5.
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import type { ApiRoute } from '../src/api/route.ts';
import { buildOpenApi } from './openapi.ts';

const companyParams = z.object({ companyId: z.uuid() });

// Made-up routes: a read and a write, neither lists REQUEST_REJECTED in `errors`.
const routes: ApiRoute[] = [
  {
    name: 'listInvoices', method: 'GET', path: '/companies/{companyId}/invoices', module: 'invoicing',
    access: 'read', idempotencyKey: false, params: companyParams,
    response: z.object({ items: z.array(z.object({ id: z.uuid() })), nextCursor: z.string().nullable() }),
    errors: ['FORBIDDEN'],
  },
  {
    name: 'issueInvoice', method: 'POST', path: '/companies/{companyId}/invoices', module: 'invoicing',
    access: 'write', idempotencyKey: true, params: companyParams,
    body: z.object({ number: z.string().regex(/^\d{10}$/), counterpartyEik: z.string().regex(/^\d{9}$/) }),
    response: z.object({ id: z.uuid() }),
    errors: ['VALIDATION_FAILED', 'IDEMPOTENCY_KEY_REQUIRED', 'PERIOD_LOCKED', 'FORBIDDEN'],
  },
];

type Response = { description?: string; content?: Record<string, { schema?: unknown }> };

describe('К2: OpenAPI describes REQUEST_REJECTED on every route', () => {
  test.each([
    ['/api/v1/companies/{companyId}/invoices', 'get'],
    ['/api/v1/companies/{companyId}/invoices', 'post'],
  ] as const)('К2: %s %s has a 4XX answer with REQUEST_REJECTED in the error format', (path, method) => {
    const doc = buildOpenApi(routes) as { paths?: Record<string, Record<string, { responses?: Record<string, Response> }>> };
    const responses = doc.paths?.[path]?.[method]?.responses ?? {};
    const range = responses['4XX']; // К2: "всеки друг 4xx"; OpenAPI 3.1.0 range key

    expect(range?.description ?? '').toContain('REQUEST_REJECTED'); // К2: "а OpenAPI не го описва"
    expect(range?.content?.['application/json']?.schema).toEqual({ $ref: '#/components/schemas/ApiError' }); // ADR-002 §8
  });
});
