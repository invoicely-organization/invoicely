// The resources that answer from MSW in `pnpm dev:mock` (names of handlersByResource in handlers.ts). The task
// "Свързване" of a resource removes it from here; then `pnpm dev:mock` sends its requests to the real api.
// INV-115: the api has no reference routes yet (INV-119, INV-122, INV-125).
// INV-223: the counterparties are connected (the api of INV-143 answers them, and GET /registry/eik/{eik} since INV-82).
// INV-224: the products are connected (the api of INV-156 answers them).
export const enabledResources: readonly string[] = [
  'vat-treatments',
  'files',
];
