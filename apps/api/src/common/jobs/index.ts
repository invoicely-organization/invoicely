// common/jobs: the background jobs. pg-boss runs in the process of the api until the worker
// is a process of its own; `JOBS_ENABLED` says whether this process takes jobs. It owns the queue jobs.cleanup and the
// table operations (the long operations) with its route GET /companies/{companyId}/jobs/{jobId}.
// `Jobs.enqueueDocumentPdf` is the only place that sends invoicing.pdf, `Jobs.enqueueExpenseScan` documents.scan. The start of the jobs sends nothing:
// `DailyWork` starts the work of the day of the server at the first GET /me of the day (`Jobs.sendDaily`:
// jobs.cleanup, audit.partitions, fx.rates). Infrastructure: it never imports a module; a module registers the handlers of its
// queues with `Jobs.register`.
export { JobsModule } from './jobs.module.js';
export { DailyWork } from './daily-work.js';
export { companyIdOf, documentPdfDataOf, expenseScanDataOf, Jobs, operationOf } from './jobs.js';
export type { DocumentPdfData, ExpenseScanData, JobHandler, JobsOptions, JobTx, TakenJob } from './jobs.js';
export { jobLog, safeErrorText } from './job-log.js';
export { JOBS_POLLING_SECONDS, QUEUES } from './queues.js';
export type { QueueName } from './queues.js';
