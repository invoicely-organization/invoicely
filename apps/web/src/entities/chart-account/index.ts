// entities/chart-account: an account („Сметка“) of the chart of a company (INV-83; ADR-003 §9): the query of
// GET /chart-accounts and the labels of the kinds.
export { chartAccountKeys, useChartAccounts } from './chart-account-queries';
export type { ChartAccount, ChartAccountType } from './chart-account-queries';
export { chartAccountTexts } from './texts';
