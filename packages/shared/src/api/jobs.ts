import { z } from 'zod';
import { DOCUMENT_STATUSES } from '../enums.ts';
import { companyParamsSchema, momentSchema, uuidSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The status of a long operation (ADR-002 §8 "Дълги операции"; the `operations` of common/jobs, ADR-003 §19). A route
// that answers 202 with a `jobId` adds the form of its `result` here.

// The status of an operation (ADR-003 §19 `operations.status`).
export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'failed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

// How far the operation is: "47 от 120".
export const jobProgressSchema = z.object({ done: z.int().min(0), total: z.int().min(0) });
export type JobProgress = z.infer<typeof jobProgressSchema>;

// The result of the extraction of a document (POST /documents, INV-133): the document and its status after it.
export const extractionResultSchema = z.object({
  documentId: uuidSchema,
  documentStatus: z.enum(DOCUMENT_STATUSES),
});
export type ExtractionResult = z.infer<typeof extractionResultSchema>;

// The result of the refresh of a company (POST /companies/{companyId}/refresh, INV-86): the new time of
// company_states.refreshed_at, the "Последна проверка" of the screen.
export const refreshResultSchema = z.object({ refreshedAt: momentSchema });
export type RefreshResult = z.infer<typeof refreshResultSchema>;

// The result of a succeeded operation, one form per kind of operation; null until it succeeds. A route that answers 202
// adds its form as a new member of this union, so the forms already here do not change. Today: the extraction and the
// refresh of a company.
export const jobResultSchema = z.union([extractionResultSchema, refreshResultSchema]);
export type JobResult = z.infer<typeof jobResultSchema>;

// The error of a failed operation: a code and a message in Bulgarian, as in the error answers (ADR-002 §8).
export const jobErrorSchema = z.object({ code: z.string(), message: z.string() });
export type JobError = z.infer<typeof jobErrorSchema>;

export const jobSchema = z.object({
  jobId: uuidSchema,
  status: z.enum(JOB_STATUSES),
  progress: jobProgressSchema.nullable(),
  result: jobResultSchema.nullable(),
  error: jobErrorSchema.nullable(),
});
export type Job = z.infer<typeof jobSchema>;

export const jobParamsSchema = companyParamsSchema.extend({ jobId: uuidSchema });

// The status of one operation of the company; the screen polls it (ADR-001 §11).
export const getJob = {
  name: 'getJob',
  method: 'GET',
  path: '/companies/{companyId}/jobs/{jobId}',
  module: 'jobs',
  access: 'read',
  idempotencyKey: false,
  params: jobParamsSchema,
  response: jobSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND'],
} as const satisfies ApiRoute;
