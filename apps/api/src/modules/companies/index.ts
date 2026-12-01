// companies (L0): owns companies, vehicles, bank_accounts, company_vat_regimes, company_transfers; uses workspaces, audit,
// chart, periods.
// Why: ADR-011 Модули и собственост на данните. So far (INV-82) the table companies: POST
// /workspaces/{workspaceId}/companies (the company, the accesses of the members and, INV-83, its chart of accounts, its
// months and its fiscal year in one transaction), GET, PATCH
// /companies/{companyId} and GET /registry/eik/{eik} (the check digit and VIES, through common/registry); INV-92 the
// table bank_accounts: the routes listBankAccounts, createBankAccount, updateBankAccount and removeBankAccount of the
// registry (BankAccountsService; each account with its sub-account of 503 or 504 through ChartService, in one
// transaction); the move of a company into another workspace (INV-87, company_transfers): the request, its cancel, the
// lists, the accept (the company moves in one transaction with the accesses, through the service of workspaces) and the
// decline. INV-86: "Има служители" (companies.settings.hasEmployees, on by default), the creation sends the refresh of
// the deadlines (Jobs.enqueueCompanyRefresh) in its transaction, and companiesQueries gives the facts of the deadlines
// (deadlineFacts) and the ids of every company for the night (idsForJobs). Import it only through this file.
export { CompaniesModule } from './companies.module.js';
export { CompaniesService } from './companies.service.js';
export * as companiesQueries from './companies.queries.js';
export type { CompanyView, EikLookup } from './companies.service.js';
