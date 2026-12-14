// The resources that answer from MSW in `pnpm dev:mock` (names of handlersByResource in handlers.ts). A resource
// leaves this list once the api answers it; then `pnpm dev:mock` sends its requests to the real api.
export const enabledResources: readonly string[] = [
  'vat-treatments',
  'files',
];
