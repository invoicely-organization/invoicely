import { z } from 'zod';
import type { ApiRoute } from './route.ts';

// GET /registry/eik/{eik} (INV-82; ADR-002 §9 "Фирми": "контролна цифра и данните от VIES"; outside the company, ADR-002
// §9). INV-132 describes it here as the api of INV-82 answers, unchanged, so the forms of a company and of a counterparty
// get a generated hook for it. The api waits for VIES at most 5 seconds; VIES that does not answer is `unavailable`,
// not an error.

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
