// chart (L0): owns chart_accounts, chart_templates, categories, posting_rules, company_posting_rules, vat_treatments,
// parameters; uses workspaces, audit.
// Why: ADR-011 Модули и собственост на данните. Empty until the module's first task; import it only through this file.
export { ChartModule } from './chart.module.js';
