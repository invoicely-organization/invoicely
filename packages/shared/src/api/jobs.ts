import { z } from 'zod';
import { companyParamsSchema, uuidSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The status of a long operation (the `operations` of common/jobs). A route that answers 202 with a `jobId` adds the form of its `result` here.

// The status of an operation (`operations.status`).
export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'failed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

// How far the operation is: "47 от 120".
export const jobProgressSchema = z.object({ done: z.int().min(0), total: z.int().min(0) });
export type JobProgress = z.infer<typeof jobProgressSchema>;

// The result of a succeeded operation, one form per kind of operation; null until it succeeds. No operation gives a
// result yet: a route that answers 202 with one puts its form here.
export const jobResultSchema = z.null();
export type JobResult = z.infer<typeof jobResultSchema>;

// The error of a failed operation: a code and a message in Bulgarian, as in the error answers.
export const jobErrorSchema = z.object({ code: z.string(), message: z.string() });
export type JobError = z.infer<typeof jobErrorSchema>;

export const jobSchema = z.object({
  jobId: uuidSchema,
  status: z.enum(JOB_STATUSES),
  progress: jobProgressSchema.nullable(),
  result: jobResultSchema,
  error: jobErrorSchema.nullable(),
});
export type Job = z.infer<typeof jobSchema>;

export const jobParamsSchema = companyParamsSchema.extend({ jobId: uuidSchema });

// The status of one operation of the company; the screen polls it.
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
