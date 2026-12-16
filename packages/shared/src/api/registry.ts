import { z } from 'zod';
import type { ApiRoute } from './route.ts';

// GET /registry/eik/{eik}: the check digit of an ЕИК and what VIES knows about it, outside any company. It is in the
// contract so the forms of a company and of a counterparty get a generated hook for it. The api waits for VIES at most
// 5 seconds; VIES that does not answer is `unavailable`, not an error.

// What VIES knows about the Bulgarian VAT number of the ЕИК: found, with the name and the address it gives (null when
// it gives none); not found; or no answer.
export const viesLookupSchema = z.union([
  z.object({ status: z.literal('found'), name: z.string().nullable(), address: z.string().nullable() }),
  z.object({ status: z.enum(['not_found', 'unavailable']) }),
]);
export type ViesLookup = z.infer<typeof viesLookupSchema>;

// The answer: the ЕИК as asked; `valid` is the check digit; `vatNumber` is BG plus the ЕИК when VIES found it, else
// null; `vies` is null for a wrong ЕИК (VIES is not asked).
export const eikLookupSchema = z.object({
  eik: z.string(),
  valid: z.boolean(),
  vatNumber: z.string().nullable(),
  vies: viesLookupSchema.nullable(),
});
export type EikLookup = z.infer<typeof eikLookupSchema>;

export const eikParamsSchema = z.object({ eik: z.string() });

export const lookupEik = {
  name: 'lookupEik',
  method: 'GET',
  path: '/registry/eik/{eik}',
  module: 'companies',
  access: 'read',
  idempotencyKey: false,
  params: eikParamsSchema,
  response: eikLookupSchema,
  errors: [],
} as const satisfies ApiRoute;

// GET /registry/vat/{vatNumber}: what VIES knows about a VAT number of another member state, outside any company, so
// a counterparty of the EU is found by its number before it is written. `country` is the member state of the prefix
// (GR for EL); `vies` is null for a text that is not such a number (VIES is not asked).
export const vatNumberLookupSchema = z.object({
  vatNumber: z.string(),
  country: z.string().nullable(),
  vies: viesLookupSchema.nullable(),
});
export type VatNumberLookup = z.infer<typeof vatNumberLookupSchema>;

export const vatNumberParamsSchema = z.object({ vatNumber: z.string() });

export const lookupVatNumber = {
  name: 'lookupVatNumber',
  method: 'GET',
  path: '/registry/vat/{vatNumber}',
  module: 'companies',
  access: 'read',
  idempotencyKey: false,
  params: vatNumberParamsSchema,
  response: vatNumberLookupSchema,
  errors: [],
} as const satisfies ApiRoute;
