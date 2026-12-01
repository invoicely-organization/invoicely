// The Orval client of the API (ADR-001 §1, §4), generated from packages/shared/openapi.json by `pnpm contract:build`
// (packages/shared/scripts/contract.ts gives ORVAL_INPUT and ORVAL_OUTPUT). The output is never edited by hand.
import { defineConfig } from 'orval';

const input = process.env['ORVAL_INPUT'] ?? '../../packages/shared/openapi.json';
const output = process.env['ORVAL_OUTPUT'] ?? './src/shared/api/generated';

export default defineConfig({
  invoicely: {
    input: { target: input },
    output: {
      mode: 'tags-split',
      target: `${output}/api.ts`,
      schemas: `${output}/model`,
      client: 'react-query',
      httpClient: 'fetch',
      clean: true,
      // Header parameters are arguments of the generated function: Idempotency-Key is required where the route asks
      // for it, so the call does not compile without it (К2).
      headers: true,
      override: {
        // Every generated function goes through the request wrapper of shared/api (К9); it returns the body of a
        // success and throws ApiError for an error answer.
        mutator: { path: './src/shared/api/api-fetch.ts', name: 'apiFetch' },
        fetch: { includeHttpResponseReturnType: false },
        // ADR-001 §4: the key of every hook comes from shared/api/query-key.ts and starts with ["company", companyId]
        // under /companies/{companyId}; the key functions (getXxxQueryKey) stay exported for invalidation.
        query: {
          queryKey: { path: './src/shared/api/query-key.ts', name: 'buildQueryKey' },
          shouldExportKeys: true,
        },
      },
    },
  },
});
