import { z } from 'zod';
import { CHART_ACCOUNT_TYPES, CHART_ANALYTICS } from '../enums.ts';
import { companyParamsSchema, listOf, uuidSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The chart of accounts of a company (INV-83; ADR-003 §9; ADR-012 §1 т. 1; ADR-002 §9). Read only in M1: the
// sub-accounts come with M4, as do hiding and archiving, so the registry has no route that writes it.

// The code of an account by the chart of НАП: 3 to 5 digits (ADR-003 §9).
export const napAccountCodeSchema = z.string().regex(/^\d{3,5}$/);

// An account („Сметка“).
export const chartAccountSchema = z.object({
  id: uuidSchema,
  code: z.string(),
  name: z.string(),
  parentId: uuidSchema.nullable(),
  accountType: z.enum(CHART_ACCOUNT_TYPES),
  // null for an account without a match in the chart of НАП (a finding, not a refusal; ADR-003 §9).
  napAccountCode: napAccountCodeSchema.nullable(),
  analytics: z.enum(CHART_ANALYTICS),
  isActive: z.boolean(),
  isTechnical: z.boolean(),
});
export type ChartAccount = z.infer<typeof chartAccountSchema>;

// The accounts of the company by code. One page.
export const listChartAccounts = {
  name: 'listChartAccounts',
  method: 'GET',
  path: '/companies/{companyId}/chart-accounts',
  module: 'chart',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  response: listOf(chartAccountSchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;
