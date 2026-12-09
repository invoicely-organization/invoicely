// The queues of the api with their explicit settings (ADR-002 §6: "Опашките са с изрични настройки; никоя не ползва
// стойностите по подразбиране на pg-boss"). A new queue first goes into the table of ADR-002 §6, then here; its name
// starts with the name of its owner (ADR-011).
//
// The names of the options are pg-boss's. "Опити" of the table is the number of attempts; pg-boss's retryLimit counts
// the retries after the first attempt (https://github.com/timgit/pg-boss/blob/master/docs/api/queues.md, read
// 01.12.2026), so retryLimit = attempts − 1. "Пауза" is retryDelay in seconds, "нарастваща" is retryBackoff, "Лимит на
// опит" is expireInSeconds.

export const DEAD_LETTER_QUEUE = 'checks.dead-letter';

export interface QueueSettings {
  readonly policy: 'standard' | 'stately';
  readonly retryLimit: number;
  readonly retryDelay: number;
  readonly retryBackoff: boolean;
  readonly expireInSeconds: number;
  // ADR-002 §6 правило 3: every queue sends a job that failed its last attempt to checks.dead-letter.
  readonly deadLetter?: typeof DEAD_LETTER_QUEUE;
}

// The dead letter queue is first: pg-boss wants it to exist before a queue points to it.
export const QUEUES = {
  // The jobs after their last failed attempt; its handler makes a finding. 5 attempts, 1 min pause, 1 min per attempt.
  'checks.dead-letter': { policy: 'standard', retryLimit: 4, retryDelay: 60, retryBackoff: false, expireInSeconds: 60 },
  // The checks of a company and a period. 3 attempts, 10 s growing pause, 2 min per attempt. `stately`: at most one
  // waiting and one running job per key (ADR-002 §6 правило 5).
  'checks.run': {
    policy: 'stately',
    retryLimit: 2,
    retryDelay: 10,
    retryBackoff: true,
    expireInSeconds: 120,
    deadLetter: DEAD_LETTER_QUEUE,
  },
  // INV-86: the deadlines, the tasks and the state of one company; sent when a company is created, by „Провери сега“,
  // by the first login of the day in its workspace (INV-221) and by tasks.nightly (Jobs.enqueueCompanyRefresh). 3 attempts, 30 s pause, 2 min per attempt. `stately` with the
  // key {companyId}:company: one refresh of a company waits at a time (К12).
  'tasks.refresh': {
    policy: 'stately',
    retryLimit: 2,
    retryDelay: 30,
    retryBackoff: false,
    expireInSeconds: 120,
    deadLetter: DEAD_LETTER_QUEUE,
  },
  // INV-86: every night at 02:00 Sofia time, one tasks.refresh per company and the checks of its open periods. 2
  // attempts, 5 min pause, 5 min per attempt.
  'tasks.nightly': {
    policy: 'standard',
    retryLimit: 1,
    retryDelay: 300,
    retryBackoff: false,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER_QUEUE,
  },
  // INV-219: the PDF of an issued document, sent by its issuing (Jobs.enqueueDocumentPdf). 3 attempts, 30 s growing
  // pause, 2 min per attempt.
  'invoicing.pdf': {
    policy: 'standard',
    retryLimit: 2,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 120,
    deadLetter: DEAD_LETTER_QUEUE,
  },
  // Every month, and at the first login of a day: the parts of the audit log 3 months ahead. 3 attempts, 1 h pause, 5 min per attempt.
  'audit.partitions': {
    policy: 'standard',
    retryLimit: 2,
    retryDelay: 3600,
    retryBackoff: false,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER_QUEUE,
  },
  // Every night, and at the first login of a day: deletes the idempotency keys older than 7 days. 2 attempts, 10 min pause, 5 min per attempt.
  'jobs.cleanup': {
    policy: 'standard',
    retryLimit: 1,
    retryDelay: 600,
    retryBackoff: false,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER_QUEUE,
  },
} as const satisfies Readonly<Record<string, QueueSettings>>;

export type QueueName = keyof typeof QUEUES;

// The queues that run by the clock, Sofia time, in a process that does not sleep (a paid plan, ADR-013). While the api
// sleeps (the free plan) a run is missed and is not made up at the start (INV-221 т. 5): the work of the day starts at
// the first login of the day (DailyWork).
export const SCHEDULES: readonly { readonly queue: QueueName; readonly cron: string }[] = [
  { queue: 'audit.partitions', cron: '0 3 1 * *' },
  { queue: 'jobs.cleanup', cron: '30 3 * * *' },
  // ADR-002 §6: "в 02:00 софийско време".
  { queue: 'tasks.nightly', cron: '0 2 * * *' },
];
export const SCHEDULE_TIME_ZONE = 'Europe/Sofia';

// INV-221 т. 4: the work of the whole server that the first GET /me of the day sends, once a day (Jobs.sendDaily). The
// refresh of the companies is per workspace (module tasks), not tasks.nightly for every workspace.
export const DAILY_QUEUES = ['jobs.cleanup', 'audit.partitions'] as const satisfies readonly QueueName[];

// ADR-002 §6 правило 5: checks.run starts 30 s after the first change, so many changes give one run. The default of
// CHECKS_DEBOUNCE_SECONDS of common/config.
export const CHECKS_DEBOUNCE_SECONDS = 30;

// How often a worker asks the database for jobs of its queue, in seconds: the default of pg-boss's work()
// (pollingIntervalSeconds). Only the test runs give a shorter one (JOBS_POLLING_SECONDS of common/config,
// tools/e2e/stack.mjs: INV-86), so the scenarios do not wait for the jobs of the many companies they make at once.
export const JOBS_POLLING_SECONDS = 2;

// How many jobs of a queue a worker takes with one question; a full batch makes it ask again at once (INV-221).
export const JOBS_BATCH_SIZE = 10;

// ADR-013 "Спиране без загуба": on SIGTERM the running jobs are waited for at most this long.
export const STOP_TIMEOUT_MS = 180_000;
