import type { HttpHandler } from 'msw';
import { bankAccountsHandlers } from './bank-accounts.mocks';
import { companiesHandlers } from './companies.mocks';
import { counterpartiesHandlers } from './counterparties';
import { expensesHandlers } from './expenses.mocks';
import { filesHandlers } from './files.mocks';
import { productsHandlers } from './products';
import { registryHandlers } from './registry.mocks';
import { salesDocumentsHandlers } from './sales-documents.mocks';
import { peopleHandlers } from './people.mocks';
import { vatTreatmentsHandlers } from './vat-treatments.mocks';
import { workspacesHandlers } from './workspaces.mocks';

// The MSW handlers, for `pnpm dev:mock` and the tests of the screens: one file per resource of the registry (`<resource>.mocks.ts`, hand-written,
// plausible data, no faker), each listed here under its name. `checkMocks` (contract.ts) checks every answer by the
// response schema of its route. A new resource adds its file here.
export const handlersByResource: Readonly<Record<string, readonly HttpHandler[]>> = {
  'vat-treatments': vatTreatmentsHandlers,
  files: filesHandlers,
  products: productsHandlers,
  'bank-accounts': bankAccountsHandlers,
  // The counterparties of a company; GET /registry/eik/{eik} and GET /registry/vat/{vatNumber}.
  counterparties: counterpartiesHandlers,
  registry: registryHandlers,
  workspaces: workspacesHandlers,
  people: peopleHandlers,
  companies: companiesHandlers,
  'sales-documents': salesDocumentsHandlers,
  expenses: expensesHandlers,
};

// The common list: the handlers of every resource, for the Vitest server and the browser worker.
export const handlers: readonly HttpHandler[] = Object.values(handlersByResource).flat();
