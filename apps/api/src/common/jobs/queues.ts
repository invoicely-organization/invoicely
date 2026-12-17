// The queues of the api, each with explicit settings: none relies on the defaults of pg-boss. The name of a queue
// starts with the name of its owner module (ADR-0004).
//
// The names of the options are pg-boss's. "Опити" of the table is the number of attempts; pg-boss's retryLimit counts
// the retries after the first attempt (https://github.com/timgit/pg-boss/blob/master/docs/api/queues.md, read
// 01.12.2026), so retryLimit = attempts − 1. "Пауза" is retryDelay in seconds, "нарастваща" is retryBackoff, "Лимит на
// опит" is expireInSeconds.

export interface QueueSettings {
  readonly policy: 'standard' | 'stately';
  readonly retryLimit: number;
  readonly retryDelay: number;
  readonly retryBackoff: boolean;
  readonly expireInSeconds: number;
}

// A job that failed its last attempt stays in pg-boss as failed, with the line job.attempt-failed in the log.
export const QUEUES = {
  // The archive copy of the PDF of an issued document, sent by its issuing (Jobs.enqueueDocumentPdf) where
  // Storage is set up. 3 attempts, 30 s growing pause, 2 min per attempt.
  'invoicing.pdf': {
    policy: 'standard',
    retryLimit: 2,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 120,
  },
  // The scan of an uploaded expense, sent by its upload (Jobs.enqueueExpenseScan): the images of the pages of the
  // file, then the scanner. 3 attempts, 15 s growing pause, 5 min per attempt (a file of 20 pages and a slow model);
  // after the last failed one the expense awaits a confirmation with the note that the scan failed.
  'documents.scan': {
    policy: 'standard',
    retryLimit: 2,
    retryDelay: 15,
    retryBackoff: true,
    expireInSeconds: 300,
  },
  // Every month, and at the first login of a day: the parts of the audit log 3 months ahead. 3 attempts, 1 h pause, 5 min per attempt.
  'audit.partitions': {
    policy: 'standard',
    retryLimit: 2,
    retryDelay: 3600,
    retryBackoff: false,
    expireInSeconds: 300,
  },
  // Every night, and at the first login of a day: deletes the idempotency keys older than 7 days. 2 attempts, 10 min pause, 5 min per attempt.
  'jobs.cleanup': {
    policy: 'standard',
    retryLimit: 1,
    retryDelay: 600,
    retryBackoff: false,
    expireInSeconds: 300,
  },
  // On working days after the ECB publishes, and at the first login of a day: loads the rates of exchange the table
  // of module fx does not have yet. 4 attempts, 10 min growing pause (the ECB may be late or not answer), 2 min per attempt.
  'fx.rates': {
    policy: 'standard',
    retryLimit: 3,
    retryDelay: 600,
    retryBackoff: true,
    expireInSeconds: 120,
  },
} as const satisfies Readonly<Record<string, QueueSettings>>;

export type QueueName = keyof typeof QUEUES;

// The queues that run by the clock, Sofia time, in a process that does not sleep (a paid plan). While the api
// sleeps (the free plan) a run is missed and is not made up at the start: the work of the day starts at
// the first login of the day (DailyWork).
export const SCHEDULES: readonly { readonly queue: QueueName; readonly cron: string }[] = [
  { queue: 'audit.partitions', cron: '0 3 1 * *' },
  { queue: 'jobs.cleanup', cron: '30 3 * * *' },
  // The ECB publishes at around 16:00 CET, 17:00 in Sofia, on working days.
  { queue: 'fx.rates', cron: '30 17 * * 1-5' },
];
export const SCHEDULE_TIME_ZONE = 'Europe/Sofia';

// The work of the whole server that the first GET /me of the day sends, once a day (Jobs.sendDaily).
export const DAILY_QUEUES = ['jobs.cleanup', 'audit.partitions', 'fx.rates'] as const satisfies readonly QueueName[];

// How often a worker asks the database for jobs of its queue, in seconds: the default of pg-boss's work()
// (pollingIntervalSeconds). A local run may give a shorter one (JOBS_POLLING_SECONDS of common/config).
export const JOBS_POLLING_SECONDS = 2;

// How many jobs of a queue a worker takes with one question; a full batch makes it ask again at once.
export const JOBS_BATCH_SIZE = 10;

// On SIGTERM the running jobs are waited for at most this long.
export const STOP_TIMEOUT_MS = 180_000;
