// The resources that answer from MSW in `pnpm dev:mock` (names of handlersByResource in handlers.ts). The task
// "Свързване" of a resource removes it from here; then `pnpm dev:mock` sends its requests to the real api.
// INV-115: the api has no reference routes yet (INV-119, INV-122, INV-125).
// INV-133: the upload of a document and the expense without a document (INV-142, INV-153 make the api).
// INV-116: the api has no document routes and no /categories yet (INV-128).
// INV-135: the api has no /company-memory yet (INV-145).
// INV-150: the api has no products routes yet (INV-156).
// INV-132: the api has no counterparties routes yet (INV-143); GET /registry/eik/{eik} is answered by the api (INV-82).
export const enabledResources: readonly string[] = [
  'vat-treatments',
  'fx-rates',
  'files',
  'document-upload',
  'document-manual',
  'document',
  'categories',
  'company-memory',
  'products',
  'counterparties',
];
