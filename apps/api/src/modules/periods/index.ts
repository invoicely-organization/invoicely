// periods (L0): owns periods, submissions, fiscal_years, holidays, deadline_rules; uses workspaces, audit.
// Why: ADR-011 Модули и собственост на данните. So far (INV-83) the months and the fiscal years of a company:
// PeriodsService.createForCompany and recreateForCompany (called by companies in its transaction, with the dates as
// arguments; periods never reads companies), ensureNextMonth (for tasks.refresh, INV-86) and GET
// /companies/{companyId}/periods; periodsQueries gives the deadline rules, the non-working days and the open months
// (INV-86). Import it only through this file.
export { PeriodsModule } from './periods.module.js';
export { PeriodsService } from './periods.service.js';
export * as periodsQueries from './periods.queries.js';
