// entities/finding: a finding ("Находка") of a check on a company: the query of GET /companies/{id}/findings, the
// words of the severity and FindingAlert, the block of one finding (INV-84).
export { findingKeys, useCompanyFindings } from './finding-queries';
export type { Finding, FindingsList } from './finding-queries';
export { findingTexts } from './texts';
export { FindingAlert } from './finding-alert';
