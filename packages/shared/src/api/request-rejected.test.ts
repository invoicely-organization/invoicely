// INV-193 К1 and К2: the code of a 4xx of the HTTP layer the contract has no own code for (405, 413, 429, any other 4xx)
// is one code of the contract, REQUEST_REJECTED, and the check of an answer accepts it with every 4xx on every route
// (the review warnings on packages/shared/src/api/errors.ts:20 and :29 of PR #24).
//
// Decision (the task leaves the code to Yoan; the runner does not wait): REQUEST_REJECTED stays. Yoan has not named
// another code ("4xx без собствен код да ползват кода, който той посочи"), and INV-188 К1 already needs some code of
// ERROR_CODES for an unknown 4xx such as 418, which no "own code per status" can cover. So of the two fixes К2 offers,
// "проверката да приема REQUEST_REJECTED с всеки 4xx" is taken: one code, no new ones.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - `./errors.ts` exports ERROR_CODES and EVERY_ROUTE_ERRORS; `./check.ts` exports
//   `responseIssues(route: ApiRoute, status: number, body: unknown): ContractIssue[]` (an empty list: the answer fits).
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { responseIssues } from './check.ts';
import { ERROR_CODES, EVERY_ROUTE_ERRORS } from './errors.ts';
import type { ApiRoute } from './route.ts';

// A made-up route that does not list REQUEST_REJECTED in `errors`.
const issueInvoice: ApiRoute = {
  name: 'issueInvoice',
  method: 'POST',
  path: '/companies/{companyId}/invoices',
  module: 'invoicing',
  access: 'write',
  idempotencyKey: true,
  params: z.object({ companyId: z.uuid() }),
  body: z.object({ number: z.string().regex(/^\d{10}$/), counterpartyEik: z.string().regex(/^\d{9}$/) }),
  response: z.object({ id: z.uuid(), number: z.string() }),
  errors: ['VALIDATION_FAILED', 'IDEMPOTENCY_KEY_REQUIRED', 'PERIOD_LOCKED', 'FORBIDDEN'],
};

function rejected(message: string): unknown {
  return { error: { code: 'REQUEST_REJECTED', message } };
}

describe('К1: one code of the contract for a 4xx without its own code', () => {
  test('К1: ERROR_CODES has REQUEST_REJECTED', () => {
    expect(ERROR_CODES as readonly string[]).toContain('REQUEST_REJECTED'); // К1: decision above, the code stays
  });
});

describe('К2: the check accepts REQUEST_REJECTED with every 4xx on every route', () => {
  test('К2: EVERY_ROUTE_ERRORS has REQUEST_REJECTED, so OpenAPI and the check know it on every route', () => {
    // К2: "REQUEST_REJECTED го няма в EVERY_ROUTE_ERRORS (packages/shared/src/api/errors.ts:41-46)".
    expect(EVERY_ROUTE_ERRORS as readonly string[]).toContain('REQUEST_REJECTED');
  });

  test.each([
    [405, 'Това действие не е позволено за този адрес'], // К2: "api отговаря с този код на 405"
    [413, 'Заявката е твърде голяма'], // К2: "413"
    [429, 'Твърде много заявки. Опитай пак след малко.'], // К2: "429"
    [418, 'Заявката не може да бъде изпълнена'], // К2: "и всеки друг 4xx"
    [400, 'Заявката не може да бъде изпълнена'], // К2: "всеки 4xx", the status ERROR_STATUS gives it today
  ])('К2: responseIssues accepts %i REQUEST_REJECTED for a route that does not list it', (status, message) => {
    // К2: "responseIssues отхвърля такъв отговор два пъти: ... check.ts:62 ... и на :63": it must reject it neither time.
    expect(responseIssues(issueInvoice, status, rejected(message))).toEqual([]);
  });

  test.each([500, 503])('К2: responseIssues still rejects REQUEST_REJECTED with %i, which is no 4xx', (status) => {
    // К2: "проверката да приема REQUEST_REJECTED с всеки 4xx": a 4xx, not any error status.
    expect(responseIssues(issueInvoice, status, rejected('Заявката не може да бъде изпълнена'))).not.toEqual([]);
  });

  test('К2: responseIssues still rejects another code with a status that is not its own', () => {
    // ADR-002 §8 ("HTTP кодове": всеки код има своя статус): only REQUEST_REJECTED is accepted with any 4xx.
    const body = { error: { code: 'FORBIDDEN', message: 'Нямаш достъп до тази фирма.' } };
    expect(responseIssues(issueInvoice, 405, body)).not.toEqual([]);
  });
});
