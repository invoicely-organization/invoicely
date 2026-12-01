// companies (L0): owns companies, vehicles, company_vat_regimes, company_transfers; uses workspaces, audit, chart, periods.
// Why: ADR-011 Модули и собственост на данните. So far (INV-82) the table companies: POST
// /workspaces/{workspaceId}/companies (the company, the accesses of the members and, INV-83, its chart of accounts, its
// months and its fiscal year in one transaction), GET, PATCH
// /companies/{companyId} and GET /registry/eik/{eik} (the check digit and VIES, through common/registry). Import it only
// through this file.
export { CompaniesModule } from './companies.module.js';
export { CompaniesService } from './companies.service.js';
export * as companiesQueries from './companies.queries.js';
export type { CompanyView, EikLookup } from './companies.service.js';
