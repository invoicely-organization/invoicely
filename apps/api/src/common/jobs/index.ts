// common/jobs: the background jobs (ADR-002 §3, §6; ADR-010 "Една точка пуска проверките"; ADR-013). pg-boss runs in
// the process of the api until the worker is a process of its own; `JOBS_ENABLED` says whether this process takes
// jobs. It owns the queue jobs.cleanup and the table operations (INV-87: read through `operationsQueries`; the first
// long operation writes it).
// `Jobs.enqueueChecks` is the only place that sends checks.run. Infrastructure: it never imports a module; a module
// registers the handlers of its queues with `Jobs.register`.
export { JobsModule } from './jobs.module.js';
export { checksRunDataOf, companyIdOf, Jobs } from './jobs.js';
export type { ChecksRunData, JobHandler, JobsOptions, JobTx, TakenJob } from './jobs.js';
export { jobLog, safeErrorText } from './job-log.js';
export { CHECKS_DEBOUNCE_SECONDS, DEAD_LETTER_QUEUE, QUEUES } from './queues.js';
export type { QueueName } from './queues.js';
export * as operationsQueries from './operations.queries.js';
