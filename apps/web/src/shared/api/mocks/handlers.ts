import type { HttpHandler } from 'msw';
import { documentManualHandlers } from './document-manual.mocks';
import { documentUploadHandlers } from './document-upload.mocks';
import { filesHandlers } from './files.mocks';
import { fxRatesHandlers } from './fx-rates.mocks';
import { sequencesHandlers } from './sequences.mocks';
import { vatTreatmentsHandlers } from './vat-treatments.mocks';

// The MSW handlers (ADR-001 §13, §18): one file per resource of the registry (`<resource>.mocks.ts`, hand-written,
// plausible data, no faker), each listed here under its name. `checkMocks` (contract.ts) checks every answer by the
// response schema of its route. A "Договор" task adds the file of its resource here.
export const handlersByResource: Readonly<Record<string, readonly HttpHandler[]>> = {
  'vat-treatments': vatTreatmentsHandlers,
  'fx-rates': fxRatesHandlers,
  files: filesHandlers,
  sequences: sequencesHandlers,
  'document-upload': documentUploadHandlers,
  'document-manual': documentManualHandlers,
};

// The common list: the handlers of every resource, for the Vitest server and the browser worker.
export const handlers: readonly HttpHandler[] = Object.values(handlersByResource).flat();
