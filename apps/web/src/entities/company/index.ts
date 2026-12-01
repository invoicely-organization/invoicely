// entities/company: a company ("Фирма") and the list of the companies of the workspace: the queries of
// GET /companies/{id}, GET /workspaces/{id}/dashboard (INV-82; INV-88: its pages, the state of a company and its chip)
// and the lookup by ЕИК.
export { companyKeys, lookupEik, useCompany, useDashboard, useDashboardPages } from './company-queries';
export type {
  Company,
  CompanyFieldsValues,
  Dashboard,
  DashboardCompany,
  DashboardFilter,
  DashboardFilters,
  DashboardState,
  EikLookup,
  NextAction,
  UpcomingDeadline,
  ViesResult,
} from './company-queries';
export { CompanyStateBadge, companyStateLabel } from './company-state';
// The firm of the address (ADR-001 §3), for the parts around the screens (INV-90: the switcher of the top bar).
export { useCompanyId } from './use-company-id';
// The sections of the card (INV-83): the links between them and the frame of a read-only section.
export { CompanySection } from './company-section';
// The answer 403 on a screen of a company (ADR-001 §11).
export { CompanyNoAccess, isNoAccess } from './company-no-access';
export { CompanySectionNav } from './company-section-nav';
export type { CompanySectionKey } from './company-section-nav';
// The rules of the start date for the forms (INV-83 К9, К10): the schema of packages/shared on today.
export { startDateIssues } from './company-start';
export type { StartDateIssues } from './company-start';
export { companyTexts } from './texts';
