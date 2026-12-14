// companies (L0): owns companies, vehicles, bank_accounts, company_vat_regimes; uses workspaces, audit.
// Why: ADR-011 Модули и собственост на данните. So far (INV-82) the table companies: POST
// /workspaces/{workspaceId}/companies (the company and the accesses of the members in one transaction), GET, PATCH
// /companies/{companyId} and GET /registry/eik/{eik} (the check digit and VIES, through common/registry); INV-92 the
// table bank_accounts: the routes listBankAccounts, createBankAccount, updateBankAccount and removeBankAccount of the
// registry (BankAccountsService); GET /workspaces/{workspaceId}/companies, the list of the companies of the workspace
// the user has an access to (the one read across companies, ADR-0005). INV-86: "Има служители"
// (companies.settings.hasEmployees, on by default). companiesQueries gives the other modules the issuer of a document,
// a bank account and the VAT registration. Import it only through this file.
export { CompaniesModule } from './companies.module.js';
export { CompaniesService } from './companies.service.js';
export * as companiesQueries from './companies.queries.js';
export type { CompanyView, EikLookup } from './companies.service.js';
