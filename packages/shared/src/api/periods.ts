import { z } from 'zod';
import { FISCAL_YEAR_STATUSES, PERIOD_KINDS } from '../enums.ts';
import { companyParamsSchema, listOf, localDateSchema, momentSchema, periodSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The periods and the fiscal years of a company (INV-83; ADR-005 §1; ADR-003 §3, §14; ADR-002 §9). Read only here: the
// locking of a month comes with M4.

// One month of one kind. `lockedAt` is null while the month is open.
export const periodItemSchema = z.object({
  kind: z.enum(PERIOD_KINDS),
  period: periodSchema,
  lockedAt: momentSchema.nullable(),
});
export type PeriodItem = z.infer<typeof periodItemSchema>;

// A fiscal year: the calendar year, the first one from "Регистрирана на" when that is in the year of the start.
export const fiscalYearSchema = z.object({
  year: z.int(),
  startDate: localDateSchema,
  endDate: localDateSchema,
  status: z.enum(FISCAL_YEAR_STATUSES),
});
export type FiscalYear = z.infer<typeof fiscalYearSchema>;

export const periodListSchema = listOf(periodItemSchema).extend({ fiscalYears: z.array(fiscalYearSchema) });
export type PeriodList = z.infer<typeof periodListSchema>;

// The months of the company from its start date, by month then kind, and its fiscal years by year. One page.
export const listPeriods = {
  name: 'listPeriods',
  method: 'GET',
  path: '/companies/{companyId}/periods',
  module: 'periods',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  response: periodListSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;
