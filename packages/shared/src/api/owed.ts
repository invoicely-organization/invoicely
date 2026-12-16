import { z } from 'zod';
import { centsSchema, companyParamsSchema, uuidSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// „Дължи“: what each counterparty of a company owes on its sales documents, in euro: the issued unpaid invoices and
// debit notes less the issued unpaid credit notes, without the proformas (the rule is `owedEurCents` of
// packages/domain, register). It is a reading of the documents, so the list „Контрагенти“ asks it beside the
// counterparties: the module of the counterparties does not read documents (ADR-0004).

// Only the counterparties whose sum is not zero, all of them at once. Below zero the company owes the counterparty.
export const owedSchema = z.object({
  items: z.array(z.object({ counterpartyId: uuidSchema, owedEurCents: centsSchema })),
});
export type Owed = z.infer<typeof owedSchema>;

export const listOwed = {
  name: 'listOwed',
  method: 'GET',
  path: '/companies/{companyId}/owed',
  module: 'invoicing',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  response: owedSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;
