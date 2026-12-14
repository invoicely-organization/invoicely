// common/jobs: the background jobs (ADR-002 §3, §6; ADR-013). pg-boss runs in the process of the api until the worker
// is a process of its own; `JOBS_ENABLED` says whether this process takes jobs. It owns the queue jobs.cleanup and the
// table operations (the long operations, ADR-002 §8) with its route GET /companies/{companyId}/jobs/{jobId}.
// `Jobs.enqueueDocumentPdf` is the only place that sends invoicing.pdf (INV-219). The start of the jobs sends nothing:
// `DailyWork` starts the work of the day of the server at the first GET /me of the day (INV-221; `Jobs.sendDaily`:
// jobs.cleanup, audit.partitions). Infrastructure: it never imports a module; a module registers the handlers of its
// queues with `Jobs.register`.
export { JobsModule } from './jobs.module.js';
export { DailyWork } from './daily-work.js';
export { companyIdOf, documentPdfDataOf, Jobs, operationOf } from './jobs.js';
export type { DocumentPdfData, JobHandler, JobsOptions, JobTx, TakenJob } from './jobs.js';
export { jobLog, safeErrorText } from './job-log.js';
export { JOBS_POLLING_SECONDS, QUEUES } from './queues.js';
export type { QueueName } from './queues.js';
