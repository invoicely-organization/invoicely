// chart (L0): owns chart_accounts, chart_templates, categories, posting_rules, company_posting_rules, vat_treatments,
// parameters; uses workspaces, audit.
// Why: ADR-011 Модули и собственост на данните. So far (INV-83) the chart of accounts of a company:
// ChartService.createForCompany (called by companies in its transaction; every row of chart_templates in force that
// day) and the route listChartAccounts of the registry (the GET of the chart of a company); INV-92: for every bank
// account its sub-account of 503 or 504 (ChartService.createSubaccount, renameSubaccount, removeSubaccount, called by
// companies in its transaction). No route writes the chart in M1. INV-119: the reference table vat_treatments (the VAT
// treatments of the sales, with the cells of the VAT return): the route listVatTreatments of the registry (what a
// document of this kind may carry on this date for this company), chartQueries.getVatTreatment and listSalesTreatments
// for the other modules, and ChartService.useCompanyVatRegistration, by which companies gives the reader of the VAT
// registration (chart never imports companies). Import it only through this file.
export { ChartModule } from './chart.module.js';
export { ChartService } from './chart.service.js';
export type { CompanyVatRegistrationReader } from './chart.service.js';
export * as chartQueries from './chart.queries.js';
export type { SalesTreatmentsFilter, VatTreatmentVersion } from './chart.queries.js';
