import { periodSchema, uuidSchema } from '@invoicely/shared';
import { Injectable } from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import type { QueryResultRow } from 'pg';
import { z } from 'zod';
import { jobLog, safeErrorText } from './job-log.js';
import {
  type QueueName,
  QUEUES,
  SCHEDULE_TIME_ZONE,
  SCHEDULES,
  STOP_TIMEOUT_MS,
  WORKERS,
  type WorkerSettings,
} from './queues.js';

// The settings of the worker of each queue, by its name (queues.ts WORKERS).
const WORKER_OF: ReadonlyMap<string, WorkerSettings> = new Map(Object.entries(WORKERS));

export interface JobsOptions {
  // The address of the database for pg-boss: the session pooler, port 5432, never the transaction pooler
  // (ADR-013 "Връзката към базата").
  readonly databaseUrl: string;
  // This process takes the jobs (JOBS_ENABLED). Sending does not depend on it.
  readonly enabled: boolean;
  // checks.run starts this many seconds after the first change (CHECKS_DEBOUNCE_SECONDS; ADR-002 §6 правило 5).
  readonly checksDebounceSeconds: number;
}

// The transaction of the change that sends a job: the job is written in it, so a change that is rolled back leaves no
// job, and a committed one never lacks it (ADR-002 §6).
export interface JobTx {
  readonly companyId: string;
  query<R extends QueryResultRow>(text: string, values?: readonly unknown[]): Promise<R[]>;
}

// What the handler of a queue gets: the identifiers the job carries (ADR-002 §6: a job carries identifiers, not data)
// and, in the dead letter queue, the queue the job failed in.
export interface TakenJob {
  readonly id: string;
  readonly data: unknown;
  readonly sourceQueue: string | null;
}
export type JobHandler = (job: TakenJob) => Promise<void>;

// The data of a checks.run job: the company and the period ('YYYY-MM'), or null for the checks of the company itself.
export interface ChecksRunData {
  readonly companyId: string;
  readonly period: string | null;
}

// A job carries identifiers only (ADR-002 §6); they are read with the schemas of the contract (packages/shared).
const jobCompanySchema = z.object({ companyId: uuidSchema });
const checksRunDataSchema = z.object({ companyId: uuidSchema, period: periodSchema.nullable().default(null) });

// The company of a job, when its data names one.
export function companyIdOf(data: unknown): string | null {
  const parsed = jobCompanySchema.safeParse(data);
  return parsed.success ? parsed.data.companyId : null;
}

// The data of a checks.run job as its handler reads it; null when it is not one (the handler then fails the job).
export function checksRunDataOf(data: unknown): ChecksRunData | null {
  const parsed = checksRunDataSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

// pg-boss in the process of the api (ADR-002 §3 `common/jobs`, §6; ADR-013 "В разработката"). Every process sends
// jobs; the one with `enabled` also takes them. A module gives the handler of each of its queues with `register`
// (common never imports a module), and main.ts calls `start` before the api takes requests and `stop` on SIGTERM.
@Injectable()
export class Jobs {
  private boss: PgBoss | null = null;
  // By the name of the queue; only `register` adds one, with a QueueName.
  private readonly handlers = new Map<string, JobHandler>();

  constructor(private readonly options: JobsOptions) {}

  // The handler of a queue, given by its owner (ADR-011) before `start`.
  register(queue: QueueName, handler: JobHandler): void {
    if (this.handlers.has(queue)) throw new Error(`The queue ${queue} already has a handler`);
    this.handlers.set(queue, handler);
  }

  // Creates the tables of pg-boss when they are missing (in the schema of migration 0016), gives every queue its
  // settings, and with `enabled` starts the schedules and the workers. An error here stops the start of the api.
  async start(): Promise<void> {
    const { enabled } = this.options;
    // Every queue has its owner's handler before the jobs start (ADR-011): a queue nobody takes would only fill up.
    const unhandled = Object.keys(QUEUES).filter((queue) => !this.handlers.has(queue));
    if (enabled && unhandled.length > 0) throw new Error(`No handler for the queues ${unhandled.join(', ')}`);
    const boss = new PgBoss({
      connectionString: this.options.databaseUrl,
      schema: 'pgboss',
      createSchema: false,
      application_name: 'invoicely-jobs',
      max: 4,
      // The process that does not take jobs does not maintain the queues or run the schedules either.
      supervise: enabled,
      schedule: enabled,
    });
    boss.on('error', (error) => jobLog.error({ event: 'jobs.error', error: safeErrorText(error) }));
    await boss.start();
    for (const [name, { policy, ...settings }] of Object.entries(QUEUES)) {
      if ((await boss.getQueue(name)) === null) await boss.createQueue(name, { policy, ...settings });
      else await boss.updateQueue(name, settings);
    }
    this.boss = boss;
    if (!enabled) return;

    for (const { queue, cron } of SCHEDULES) {
      await boss.schedule(queue, cron, null, { tz: SCHEDULE_TIME_ZONE, missed: 'once' });
      // The api sleeps without requests (ADR-013), so a run by the clock can be missed: every start sends one too.
      // The handlers are idempotent.
      await boss.send(queue, null);
    }
    for (const [queue, handler] of this.handlers) {
      const worker = WORKER_OF.get(queue);
      if (worker === undefined) throw new Error(`The queue ${queue} has no worker settings in queues.ts`);
      await boss.work(queue, { includeMetadata: true, ...worker }, async ([job]) => {
        if (job === undefined) return;
        try {
          await handler({ id: job.id, data: job.data, sourceQueue: job.sourceName });
        } catch (error) {
          jobLog.warn({
            event: 'job.attempt-failed',
            queue,
            jobId: job.id,
            companyId: companyIdOf(job.data),
            attempt: job.retryCount + 1,
            error: safeErrorText(error),
          });
          throw error;
        }
      });
    }
    jobLog.log({ event: 'jobs.started', message: 'Background jobs started', queues: [...this.handlers.keys()] });
  }

  // ADR-013 "Спиране без загуба": takes no new job, waits for the running ones and closes the connections. A job that
  // is still cut off runs again after its limit; the handlers are idempotent.
  async stop(): Promise<void> {
    const boss = this.boss;
    this.boss = null;
    if (boss === null) return;
    await boss.stop({ graceful: true, timeout: STOP_TIMEOUT_MS });
    if (this.options.enabled) jobLog.log({ event: 'jobs.stopped', message: 'Background jobs stopped' });
  }

  // The only place that starts the checks (ADR-010 "Една точка пуска проверките"): every service that changes data of
  // a company calls it in the transaction of the change. The key is {companyId}:{period} ("company" for the checks of
  // the company itself): at most one waiting and one running job per key, starting 30 s later, so many changes give
  // one run. `reason` says what changed ("company.updated"); it is for the log, the checks do not read it.
  async enqueueChecks(tx: JobTx, period: string | null, reason: string): Promise<void> {
    const data: ChecksRunData = { companyId: tx.companyId, period };
    await this.started().send(
      'checks.run',
      { ...data, reason },
      {
        singletonKey: `${tx.companyId}:${period ?? 'company'}`,
        startAfter: this.options.checksDebounceSeconds,
        db: { executeSql: async (text, values) => ({ rows: await tx.query(text, values) }) },
      },
    );
  }

  private started(): PgBoss {
    if (this.boss === null) throw new Error('The background jobs are not started (Jobs.start)');
    return this.boss;
  }
}
