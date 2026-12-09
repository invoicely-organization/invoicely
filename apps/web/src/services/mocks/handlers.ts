import type { HttpHandler } from 'msw';
import { documentManualHandlers } from './document-manual.mocks';
import { documentUploadHandlers } from './document-upload.mocks';
import { bankAccountsHandlers } from './bank-accounts.mocks';
import { categoriesHandlers } from './categories';
import { chartAccountsHandlers } from './chart-accounts.mocks';
import { companiesHandlers } from './companies.mocks';
import { companyMemoryHandlers } from './company-memory';
import { counterpartiesHandlers } from './counterparties';
import { dashboardHandlers } from './dashboard.mocks';
import { documentHandlers } from './document';
import { filesHandlers } from './files.mocks';
import { findingsHandlers } from './findings.mocks';
import { issuedInvoicesHandlers } from './issued-invoices.mocks';
import { periodsHandlers } from './periods.mocks';
import { fxRatesHandlers } from './fx-rates.mocks';
import { productsHandlers } from './products';
import { registryHandlers } from './registry.mocks';
import { sequencesHandlers } from './sequences.mocks';
import { tasksHandlers } from './tasks.mocks';
import { teamHandlers } from './team.mocks';
import { transfersHandlers } from './transfers.mocks';
import { vatTreatmentsHandlers } from './vat-treatments.mocks';
import { workspacesHandlers } from './workspaces.mocks';

// The MSW handlers (ADR-001 §13, §18): one file per resource of the registry (`<resource>.mocks.ts`, hand-written,
// plausible data, no faker), each listed here under its name. `checkMocks` (contract.ts) checks every answer by the
// response schema of its route. A "Договор" task adds the file of its resource here.
export const handlersByResource: Readonly<Record<string, readonly HttpHandler[]>> = {
  'vat-treatments': vatTreatmentsHandlers,
  'fx-rates': fxRatesHandlers,
  files: filesHandlers,
  products: productsHandlers,
  sequences: sequencesHandlers,
  'document-upload': documentUploadHandlers,
  'document-manual': documentManualHandlers,
  // INV-116: the document of the work screen and the categories (mocks/document.ts and mocks/categories.ts, the names
  // the task gives).
  document: documentHandlers,
  categories: categoriesHandlers,
  // INV-135: the company memory (mocks/company-memory.ts, the name the task gives).
  'company-memory': companyMemoryHandlers,
  // INV-83: the months, the fiscal years and the chart of accounts of a company.
  periods: periodsHandlers,
  'chart-accounts': chartAccountsHandlers,
  // INV-92: the bank accounts of a company.
  'bank-accounts': bankAccountsHandlers,
  // INV-86: the deadlines, the tasks and the state of a company, and „Провери сега“.
  tasks: tasksHandlers,
  // INV-87: the move of a company into another workspace.
  transfers: transfersHandlers,
  // INV-132: the counterparties of a company (mocks/counterparties.ts, the name the task gives) and GET
  // /registry/eik/{eik} of INV-82.
  counterparties: counterpartiesHandlers,
  registry: registryHandlers,
  // INV-88: the dashboard „Табло“.
  dashboard: dashboardHandlers,
  // INV-222: the routes of the first stage: the user and his workspace, the team, a company, its findings.
  workspaces: workspacesHandlers,
  team: teamHandlers,
  companies: companiesHandlers,
  findings: findingsHandlers,
  // INV-219: the issued invoices: the list, a draft, the preview of the sums, „Издай“ and the PDF.
  'issued-invoices': issuedInvoicesHandlers,
};

// The common list: the handlers of every resource, for the Vitest server and the browser worker.
export const handlers: readonly HttpHandler[] = Object.values(handlersByResource).flat();
