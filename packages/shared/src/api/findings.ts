import { z } from 'zod';
import { FINDING_SEVERITIES, FINDING_SOURCES, FINDING_STATUSES } from '../enums.ts';
import { companyParamsSchema, listOf, momentSchema, periodSchema, REQUIRED_FIELD_MESSAGE, uuidSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The findings of a company (ADR-002 §9 "Находки", ADR-010; INV-84), described as the api answers since M1 (INV-222).

export const findingSchema = z.object({
  id: uuidSchema,
  checkCode: z.string(),
  severity: z.enum(FINDING_SEVERITIES),
  source: z.enum(FINDING_SOURCES),
  status: z.enum(FINDING_STATUSES),
  // The text the card shows as it is (ADR-003 §17 `findings.message`).
  message: z.string(),
  details: z.record(z.string(), z.unknown()),
  entityType: z.string(),
  entityId: z.string(),
  period: periodSchema.nullable(),
  version: z.int(),
  createdAt: momentSchema,
  updatedAt: momentSchema,
});
export type Finding = z.infer<typeof findingSchema>;

export const FINDING_REASON_REQUIRED_MESSAGE = 'Въведи причина';
export const FINDING_REASON_MAX = 500;

// The body of POST .../dismiss: "Защо е наред?" (empty or spaces only is refused, INV-84 К5) and the `version` the user
// saw (ADR-002 §8 "Версия").
export const dismissFindingSchema = z.object({
  reason: z
    .string({ error: FINDING_REASON_REQUIRED_MESSAGE })
    .trim()
    .min(1, { error: FINDING_REASON_REQUIRED_MESSAGE })
    .max(FINDING_REASON_MAX, { error: `До ${String(FINDING_REASON_MAX)} знака` }),
  version: z.int({ error: REQUIRED_FIELD_MESSAGE }).positive(),
});
export type DismissFindingInput = z.output<typeof dismissFindingSchema>;

export const findingParamsSchema = companyParamsSchema.extend({ findingId: uuidSchema });

// The open findings of the company. One page.
export const listFindings = {
  name: 'listFindings',
  method: 'GET',
  path: '/companies/{companyId}/findings',
  module: 'checks',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  response: listOf(findingSchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// „Наред е“: the open finding becomes dismissed with the reason. Another version, or a finding that is not open any
// more, is 409 VERSION_CONFLICT with the finding in `details.current`.
export const dismissFinding = {
  name: 'dismissFinding',
  method: 'POST',
  path: '/companies/{companyId}/findings/{findingId}/dismiss',
  module: 'checks',
  access: 'write',
  idempotencyKey: true,
  params: findingParamsSchema,
  body: dismissFindingSchema,
  response: findingSchema,
  status: 200,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'IDEMPOTENCY_KEY_REQUIRED', 'IDEMPOTENCY_KEY_REUSED', 'VERSION_CONFLICT'],
} as const satisfies ApiRoute;
