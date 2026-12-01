import { z } from 'zod';
import { eikSchema, userRefSchema, vatNumberSchema } from './documents.ts';
import { companyParamsSchema, listOf, momentSchema, uuidSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The company memory (INV-135; ADR-003 §9 `company_memory`, ADR-006 §3; ADR-002 §9 "Документи" `/company-memory`):
// the confirmed default category of one counterparty of the company. It is remembered when a document is confirmed with
// `rememberCategory: true` (INV-116) and fills the category of the next document of the same supplier, with the source
// `memory` and the origin `previous_document`. "Забрави" does not delete: the memory stops being valid from today.

// The message of MEMORY_NOT_FOUND: an unknown id or the memory of another company.
export const MEMORY_NOT_FOUND_MESSAGE = 'Няма такава запомнена категория';

// The most rows of one page of the list.
export const MAX_COMPANY_MEMORY_LIMIT = 100;

// The counterparty of the memory; a foreign one may have no EIK, and one without VAT registration no VAT number.
export const companyMemoryCounterpartySchema = z.object({
  id: uuidSchema,
  name: z.string().min(1),
  eik: eikSchema.nullable(),
  vatNumber: vatNumberSchema.nullable(),
});

// The remembered category: the version of the category (ADR-006 §3), its code and title.
export const companyMemoryCategorySchema = z.object({
  id: uuidSchema,
  code: z.string().min(1),
  title: z.string().min(1),
});

// One remembered category of a counterparty of the company.
export const companyMemorySchema = z.object({
  id: uuidSchema,
  counterparty: companyMemoryCounterpartySchema,
  category: companyMemoryCategorySchema,
  confirmedBy: userRefSchema,
  confirmedAt: momentSchema,
  // The document whose confirmation remembered the category ("откъде е предложението").
  sourceDocumentId: uuidSchema,
});
export type CompanyMemory = z.infer<typeof companyMemorySchema>;

// The query of GET /company-memory: `q` is a part of the name or the EIK of the counterparty; `limit` up to 100. The
// query arrives from the URL as text, so `limit` is coerced to a whole number.
export const companyMemoryQuerySchema = z.object({
  q: z.string().optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_COMPANY_MEMORY_LIMIT).optional(),
});
export type CompanyMemoryQuery = z.infer<typeof companyMemoryQuerySchema>;

export const companyMemoryParamsSchema = companyParamsSchema.extend({ memoryId: uuidSchema });

// The memory of the company, by the name of the counterparty.
export const listCompanyMemory = {
  name: 'listCompanyMemory',
  method: 'GET',
  path: '/companies/{companyId}/company-memory',
  module: 'documents',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  query: companyMemoryQuerySchema,
  response: listOf(companyMemorySchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// "Забрави": the memory stops being valid from today (ADR-006 §3: a change is a new end of validity, not a delete).
// A second DELETE of a forgotten memory answers 204 again, so a double click is safe.
export const forgetCompanyMemory = {
  name: 'forgetCompanyMemory',
  method: 'DELETE',
  path: '/companies/{companyId}/company-memory/{memoryId}',
  module: 'documents',
  access: 'write',
  idempotencyKey: false,
  params: companyMemoryParamsSchema,
  response: z.undefined(),
  status: 204,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'MEMORY_NOT_FOUND'],
} as const satisfies ApiRoute;
