// INV-133 К10 (document-upload and document-manual in mocks/enabled.ts, served by `pnpm dev:mock`) and К11 (no route of
// the registry without a mock; the mocks pass the contract check). Kept apart from document-upload.test.ts so they fail
// on their own assertions while the mock files do not exist yet.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - The resources are named `document-upload` and `document-manual` (the task: "`document-upload` и `document-manual`
//   са в списъка") in `enabledResources` (enabled.ts) and in `handlersByResource` (handlers.ts).
// - `pnpm dev:mock` serves the handlers of the resources of enabled.ts (browser.ts); that it starts the MSW worker at
//   all is checked by e2e/contract-foundation.test.mjs (INV-106 К11).
// - "Every route has a mock": for each route of `routes`, a handler of `handlers` answers its address with the path
//   parameters filled with sample values (as `checkMocks` of contract.ts fills them).
import { fullPath, routes, type ApiRoute } from '@invoicely/shared';
import { getResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { apiBaseUrl } from '../../../config';
import { checkMocks } from './contract';
import { enabledResources } from './enabled';
import { handlers, handlersByResource } from './handlers';

const RESOURCES = ['document-upload', 'document-manual']; // К10

// The sample values of contract.ts: the first one that passes the schema of the parameter.
const SAMPLE_VALUES = ['0193e8d4-6f70-7b92-8c9d-0e1f2a3b4c51', '2026-10', '2026-10-31', '204567893', 'invoice', 'sample'];

function sampleUrl(route: ApiRoute): string {
  const filled = fullPath(route).replace(/\{(\w+)\}/g, (_m, name: string) => {
    const params = route.params?.partial();
    const value = SAMPLE_VALUES.find((v) => params === undefined || params.safeParse({ [name]: v }).success);
    return encodeURIComponent(value ?? 'sample');
  });
  return new URL(filled, apiBaseUrl).href;
}

describe('К10: mocks/enabled.ts', () => {
  test('К10: document-upload and document-manual are in the list', () => {
    for (const resource of RESOURCES) expect(enabledResources).toContain(resource); // К10
  });

  test('К10: both have handlers, which pnpm dev:mock serves', () => {
    // browser.ts: the worker of `pnpm dev:mock` serves the handlers of the resources of enabled.ts.
    const served = enabledResources.flatMap((r) => handlersByResource[r] ?? []);
    for (const resource of RESOURCES) {
      const own = handlersByResource[resource] ?? [];
      expect(own.length, `no handlers for "${resource}"`).toBeGreaterThan(0); // К10
      for (const handler of own) expect(served).toContain(handler); // К10 "pnpm dev:mock ги сервира"
    }
  });
});

describe('К11: the contract check of INV-106', () => {
  test('К11: every route of the registry has a mock in the common list', async () => {
    const withoutMock: string[] = [];
    for (const route of routes) {
      const hasBody = route.method !== 'GET' && route.method !== 'DELETE';
      const req = new Request(sampleUrl(route), {
        method: route.method,
        ...(hasBody
          ? { body: '{}', headers: { 'content-type': 'application/json', 'Idempotency-Key': crypto.randomUUID() } }
          : {}),
      });
      if ((await getResponse([...handlers], req)) === undefined) withoutMock.push(`${route.method} ${route.path}`);
    }
    expect(withoutMock).toEqual([]); // К11 "не намира маршрут в регистъра без подменен отговор"
  });

  test('К11: the routes of this task are in the registry, so the check above covers them', () => {
    const paths = routes.map((r) => `${r.method} ${r.path}`);
    expect(paths).toEqual(
      expect.arrayContaining([
        'POST /companies/{companyId}/files/upload-url',
        'POST /companies/{companyId}/documents',
        'POST /companies/{companyId}/documents/manual',
        'GET /companies/{companyId}/jobs/{jobId}',
      ]),
    ); // "Какво правим"
  });

  test('К11: every mock answers by the response schema of its route (checkMocks)', async () => {
    await expect(checkMocks(handlers, routes)).resolves.toBeUndefined(); // К11, К9
  });
});
