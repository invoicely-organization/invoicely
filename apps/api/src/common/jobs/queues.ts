// The queues of the api with their explicit settings (ADR-002 §6: "Опашките са с изрични настройки; никоя не ползва
// стойностите по подразбиране на pg-boss"). A new queue first goes into the table of ADR-002 §6, then here; its name
// starts with the name of its owner (ADR-011).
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
  // INV-219: the archive copy of the PDF of an issued document, sent by its issuing (Jobs.enqueueDocumentPdf) where
  // Storage is set up (INV-228). 3 attempts, 30 s growing pause, 2 min per attempt.
  'invoicing.pdf': {
    policy: 'standard',
    retryLimit: 2,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 120,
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
} as const satisfies Readonly<Record<string, QueueSettings>>;

export type QueueName = keyof typeof QUEUES;

// The queues that run by the clock, Sofia time, in a process that does not sleep (a paid plan, ADR-013). While the api
// sleeps (the free plan) a run is missed and is not made up at the start (INV-221 т. 5): the work of the day starts at
// the first login of the day (DailyWork).
export const SCHEDULES: readonly { readonly queue: QueueName; readonly cron: string }[] = [
  { queue: 'audit.partitions', cron: '0 3 1 * *' },
  { queue: 'jobs.cleanup', cron: '30 3 * * *' },
];
export const SCHEDULE_TIME_ZONE = 'Europe/Sofia';

// INV-221 т. 4: the work of the whole server that the first GET /me of the day sends, once a day (Jobs.sendDaily).
export const DAILY_QUEUES = ['jobs.cleanup', 'audit.partitions'] as const satisfies readonly QueueName[];

// How often a worker asks the database for jobs of its queue, in seconds: the default of pg-boss's work()
// (pollingIntervalSeconds). A local run may give a shorter one (JOBS_POLLING_SECONDS of common/config, INV-86).
export const JOBS_POLLING_SECONDS = 2;

// How many jobs of a queue a worker takes with one question; a full batch makes it ask again at once (INV-221).
export const JOBS_BATCH_SIZE = 10;

// ADR-013 "Спиране без загуба": on SIGTERM the running jobs are waited for at most this long.
export const STOP_TIMEOUT_MS = 180_000;
