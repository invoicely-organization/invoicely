// common/jobs: the background jobs (ADR-002 §3, §6; ADR-010 "Една точка пуска проверките"; ADR-013). pg-boss runs in
// the process of the api until the worker is a process of its own; `JOBS_ENABLED` says whether this process takes
// jobs. It owns the queue jobs.cleanup and the table operations (the long operations, ADR-002 §8; INV-87 reads it
// through `operationsQueries`; the first that writes it is the refresh of a company, INV-86) with its route
// GET /companies/{companyId}/jobs/{jobId}. `Jobs.enqueueChecks` is the only place that sends checks.run,
// `Jobs.enqueueCompanyRefresh` the only one that sends tasks.refresh (with its operation), `Jobs.enqueueDocumentPdf` the
// only one that sends invoicing.pdf (INV-219). The start of the jobs sends
// nothing: `DailyWork` starts the work of the day at the first GET /me of the day (INV-221), for the server
// (`Jobs.sendDaily`: jobs.cleanup, audit.partitions) and for the workspaces of the user (what a module gave with
// `DailyWork.registerWorkspaceWork`). Infrastructure: it never imports a module; a module registers the handlers of its
// queues with `Jobs.register`.
export { JobsModule } from './jobs.module.js';
export { DailyWork } from './daily-work.js';
export type { WorkspaceDailyWork } from './daily-work.js';
export { checksRunDataOf, COMPANY_REFRESH, companyIdOf, documentPdfDataOf, Jobs, operationOf } from './jobs.js';
export type { ChecksRunData, DocumentPdfData, JobHandler, JobsOptions, JobTx, TakenJob } from './jobs.js';
export { jobLog, safeErrorText } from './job-log.js';
export { CHECKS_DEBOUNCE_SECONDS, DEAD_LETTER_QUEUE, JOBS_POLLING_SECONDS, QUEUES } from './queues.js';
export type { QueueName } from './queues.js';
export * as operationsQueries from './operations.queries.js';
