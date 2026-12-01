// entities/period: the months and the fiscal years of a company (INV-83; ADR-005 §1): the query of GET /periods, its
// key and the labels of the kinds and of the state of a month.
export { periodKeys, usePeriods } from './period-queries';
export type { FiscalYear, Period, PeriodKind, PeriodList } from './period-queries';
export { periodTexts } from './texts';
