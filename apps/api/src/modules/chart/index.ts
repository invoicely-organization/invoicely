// chart (L0): owns chart_accounts, chart_templates, categories, posting_rules, company_posting_rules, vat_treatments,
// parameters; uses workspaces, audit.
// Why: ADR-011 Модули и собственост на данните. So far (INV-83) the chart of accounts of a company:
// ChartService.createForCompany (called by companies in its transaction; every row of chart_templates in force that
// day) and the route listChartAccounts of the registry (the GET of the chart of a company); INV-92: for every bank
// account its sub-account of 503 or 504 (ChartService.createSubaccount, renameSubaccount, removeSubaccount, called by
// companies in its transaction). No route writes the chart in M1. Import it only through this file.
export { ChartModule } from './chart.module.js';
export { ChartService } from './chart.service.js';
