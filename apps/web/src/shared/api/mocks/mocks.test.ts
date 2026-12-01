// INV-106 К4 and К11: every MSW mock answers by the response schema of its route (ADR-001 §13, §18).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - packages/shared (`@invoicely/shared`) exports the registry `routes` and the type `ApiRoute` (one route: name, method,
//   path without /api/v1 with {param}, module, access, idempotencyKey, params?, query?, body?, response, errors).
// - apps/web/src/shared/api/mocks/:
//   - handlers.ts exports `handlers` (all MSW handlers, the "общ списък") and `handlersByResource`
//     (resource name -> its handlers, one file per resource);
//   - enabled.ts exports `enabledResources: readonly string[]` (the resources replaced in `pnpm dev:mock`);
//   - contract.ts exports `checkMocks(handlers, routes): Promise<void>`: it calls every handler for its route (path
//     params filled with sample values) and rejects with an Error whose message names the route (its `name` or
//     "METHOD path") and the field, when a response does not pass the route's response schema, or when a handler has
//     no route in the registry.
// - The handlers answer the address of the api (apiBaseUrl of apps/web/src/config.ts, any origin, or `*`).
import { http, HttpResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { routes, type ApiRoute } from '@invoicely/shared';
import { checkMocks } from './contract';
import { enabledResources } from './enabled';
import { handlers, handlersByResource } from './handlers';

// A probe route of the test only (К4), as a registry route of a "Договор" task would be.
const sample = z.object({ id: z.uuid(), name: z.string(), amountCents: z.int() });
const listSamples = {
  name: 'listSamples',
  method: 'GET',
  path: '/companies/{companyId}/samples',
  module: 'companies',
  access: 'read',
  idempotencyKey: false,
  params: z.object({ companyId: z.uuid() }),
  response: z.object({ items: z.array(sample), nextCursor: z.string().nullable() }),
  errors: ['FORBIDDEN', 'NOT_FOUND'],
} satisfies ApiRoute;

const ROUTE_NAME = /listSamples|GET \/(api\/v1\/)?companies\/\{companyId\}\/samples/;
const SAMPLES_URL = '*/api/v1/companies/:companyId/samples';

// Hand-written, plausible data (Agent notes: "измислени, но правдоподобни данни").
const yastrebov = { id: '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d', name: 'Ястребов ЕООД', amountCents: 116000 };
const rila = { id: '0193b7d2-4c1e-7a2b-9d3f-5e6a7b8c9d0e', name: 'Рила Консулт ООД', amountCents: 2211840 };

describe('К4: a mock whose response breaks the schema of its route', () => {
  test('К4: a mock that matches its schema passes', async () => {
    const good = http.get(SAMPLES_URL, () => HttpResponse.json({ items: [yastrebov, rila], nextCursor: null }));
    await expect(checkMocks([good], [listSamples])).resolves.toBeUndefined();
  });

  test('К4: a missing field fails and names the route and the field', async () => {
    const withoutName = { id: rila.id, amountCents: rila.amountCents };
    const bad = http.get(SAMPLES_URL, () => HttpResponse.json({ items: [yastrebov, withoutName], nextCursor: null }));
    const error = await checkMocks([bad], [listSamples]).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(Error);
    const message = error instanceof Error ? error.message : '';
    expect(message).toMatch(ROUTE_NAME); // К4: "назовава маршрута"
    expect(message).toContain('items.1.name'); // К4: "и полето"
  });

  test('К4: an amount as a fractional number fails and names the route and the field', async () => {
    // ADR-002 §8: money is integer cents, "никога дробно число".
    const bad = http.get(SAMPLES_URL, () =>
      HttpResponse.json({ items: [{ ...yastrebov, amountCents: 1160.5 }], nextCursor: null }),
    );
    const error = await checkMocks([bad], [listSamples]).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(Error);
    const message = error instanceof Error ? error.message : '';
    expect(message).toMatch(ROUTE_NAME); // К4
    expect(message).toContain('items.0.amountCents'); // К4
  });

  test('К4: a mock for an address that is not in the registry fails and names it', async () => {
    const stray = http.get('*/api/v1/companies/:companyId/mystery-reports', () => HttpResponse.json({ items: [] }));
    await expect(checkMocks([stray], [listSamples])).rejects.toThrow(/mystery-reports/);
  });
});

describe('К4: the mocks of the app', () => {
  test('К4: every mock answers by the response schema of its route in the registry', async () => {
    await expect(checkMocks(handlers, routes)).resolves.toBeUndefined();
  });
});

describe('К11: mocks/enabled.ts', () => {
  test('К11: every resource in enabled.ts has a file of handlers', () => {
    for (const resource of enabledResources) {
      expect(Object.keys(handlersByResource), `no handlers for "${resource}"`).toContain(resource);
    }
  });

  test('К11: the common list holds the handlers of every resource', () => {
    const all = Object.values(handlersByResource).flat();
    for (const handler of all) expect(handlers).toContain(handler);
  });
});
