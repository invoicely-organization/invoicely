// entities/company: a company ("Фирма") and the list of the companies of the workspace: the queries of
// GET /companies/{id}, GET /workspaces/{id}/dashboard and the lookup by ЕИК (INV-82).
export { companyKeys, lookupEik, useCompany, useDashboard } from './company-queries';
export type { Company, CompanyFieldsValues, Dashboard, DashboardCompany, EikLookup, ViesResult } from './company-queries';
// The sections of the card (INV-83): the links between them and the frame of a read-only section.
export { CompanySection } from './company-section';
export { CompanySectionNav } from './company-section-nav';
export type { CompanySectionKey } from './company-section-nav';
export { companyTexts } from './texts';
