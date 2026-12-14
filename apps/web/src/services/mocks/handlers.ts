import type { HttpHandler } from 'msw';
import { bankAccountsHandlers } from './bank-accounts.mocks';
import { companiesHandlers } from './companies.mocks';
import { counterpartiesHandlers } from './counterparties';
import { filesHandlers } from './files.mocks';
import { issuedInvoicesHandlers } from './issued-invoices.mocks';
import { productsHandlers } from './products';
import { registryHandlers } from './registry.mocks';
import { sequencesHandlers } from './sequences.mocks';
import { teamHandlers } from './team.mocks';
import { vatTreatmentsHandlers } from './vat-treatments.mocks';
import { workspacesHandlers } from './workspaces.mocks';

// The MSW handlers (ADR-001 §13, §18): one file per resource of the registry (`<resource>.mocks.ts`, hand-written,
// plausible data, no faker), each listed here under its name. `checkMocks` (contract.ts) checks every answer by the
// response schema of its route. A "Договор" task adds the file of its resource here.
export const handlersByResource: Readonly<Record<string, readonly HttpHandler[]>> = {
  'vat-treatments': vatTreatmentsHandlers,
  files: filesHandlers,
  products: productsHandlers,
  sequences: sequencesHandlers,
  // INV-92: the bank accounts of a company.
  'bank-accounts': bankAccountsHandlers,
  // INV-132: the counterparties of a company (mocks/counterparties.ts, the name the task gives) and GET
  // /registry/eik/{eik} of INV-82.
  counterparties: counterpartiesHandlers,
  registry: registryHandlers,
  // INV-222: the routes of the first stage: the user and his workspace, the team, a company.
  workspaces: workspacesHandlers,
  team: teamHandlers,
  companies: companiesHandlers,
  // INV-219: the issued invoices: the list, a draft, the preview of the sums, „Издай“ and the PDF.
  'issued-invoices': issuedInvoicesHandlers,
};

// The common list: the handlers of every resource, for the Vitest server and the browser worker.
export const handlers: readonly HttpHandler[] = Object.values(handlersByResource).flat();
