import { z } from 'zod';
import { FIELD_SOURCES, VERIFIED_BY } from '../enums.ts';
import { uuidSchema } from './primitives.ts';

// The bricks shared by the "Договор" tasks of M3 (INV-104): where the value of a field came from and the counts of the
// open findings of a record. The routes and the schemas of each feature are in their own tasks.

// Where a suggestion comes from (ADR-001 §9): the previous document of the same supplier (INV-116). The screen makes
// the text ("от предишна фактура на същия доставчик").
export const fieldOriginSchema = z.object({
  kind: z.literal('previous_document'),
  documentId: uuidSchema,
});
export type FieldOrigin = z.infer<typeof fieldOriginSchema>;

// Where the value of one field came from (ADR-003 §6): `{"source": "ai", "extractionId": "...", "verifiedBy": [...]}`.
// `extractionId` is the AI extraction that proposed the value; `origin` says where the suggestion comes from, null or
// absent when it has none; `verifiedBy` are the deterministic checks behind the confidence (ADR-002 §7), empty when
// none passed.
export const fieldSourceSchema = z.object({
  source: z.enum(FIELD_SOURCES),
  extractionId: uuidSchema.optional(),
  origin: fieldOriginSchema.nullable().optional(),
  verifiedBy: z.array(z.enum(VERIFIED_BY)),
});
export type FieldSource = z.infer<typeof fieldSourceSchema>;

// The sources of the fields of a record: the name of a field to its FieldSource (`documents.field_sources`).
export const fieldSourcesSchema = z.record(z.string(), fieldSourceSchema);
export type FieldSources = z.infer<typeof fieldSourcesSchema>;

// The open findings of a record by severity (ADR-003 §17), whole numbers from 0.
export const findingCountsSchema = z.object({
  blocking: z.int().min(0),
  critical: z.int().min(0),
  warning: z.int().min(0),
});
export type FindingCounts = z.infer<typeof findingCountsSchema>;
