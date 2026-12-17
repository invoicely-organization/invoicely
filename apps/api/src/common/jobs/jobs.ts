import { uuidSchema } from '@invoicely/shared';
import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import type { QueryResultRow } from 'pg';
import { z } from 'zod';
import type { Clock } from '../clock/index.js';
import type { Database } from '../db/index.js';
import { jobLog, safeErrorText } from './job-log.js';
import { isLastAttempt, operationError } from './operations.js';
import * as operations from './operations.repository.js';
import {
  DAILY_QUEUES,
  JOBS_BATCH_SIZE,
  JOBS_POLLING_SECONDS,
  type QueueName,
  QUEUES,
  SCHEDULE_TIME_ZONE,
  SCHEDULES,
  STOP_TIMEOUT_MS,
} from './queues.js';

export interface JobsOptions {
  // The address of the database for pg-boss: the session pooler, port 5432, never the transaction pooler.
  readonly databaseUrl: string;
  // This process takes the jobs (JOBS_ENABLED). Sending does not depend on it.
  readonly enabled: boolean;
  // How often a worker asks for jobs (JOBS_POLLING_SECONDS; pg-boss's default 2 s when not given).
  readonly pollingSeconds?: number;
}

// The transaction of the change that sends a job: the job is written in it, so a change that is rolled back leaves no
// job, and a committed one never lacks it.
export interface JobTx {
  readonly companyId: string;
  query<R extends QueryResultRow>(text: string, values?: readonly unknown[]): Promise<R[]>;
}

// What the handler of a queue gets: the identifiers the job carries (a job carries identifiers, not data).
export interface TakenJob {
  readonly id: string;
  readonly data: unknown;
  // This attempt is the last one of the settings of the queue: a handler that fails now is not called again.
  readonly lastAttempt: boolean;
}
// A handler may give back the result of its operation (`result` of GET /companies/{companyId}/jobs/{jobId}).
export type JobHandler = (job: TakenJob) => Promise<unknown>;

// A job carries identifiers only; they are read with the schemas of the contract (packages/shared).
const jobCompanySchema = z.object({ companyId: uuidSchema });
// The job of a long operation also carries the id of its operation (the jobId of the api).
const operationJobSchema = z.object({ companyId: uuidSchema, operationId: uuidSchema });

const documentPdfDataSchema = z.object({ companyId: uuidSchema, documentId: uuidSchema });
export type DocumentPdfData = z.infer<typeof documentPdfDataSchema>;

// The data of an invoicing.pdf job as its handler reads it; null when it is not one (the handler then fails the job).
export function documentPdfDataOf(data: unknown): DocumentPdfData | null {
  const parsed = documentPdfDataSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

const expenseScanDataSchema = z.object({ companyId: uuidSchema, documentId: uuidSchema });
export type ExpenseScanData = z.infer<typeof expenseScanDataSchema>;

// The data of a documents.scan job as its handler reads it; null when it is not one (the handler then fails the job).
export function expenseScanDataOf(data: unknown): ExpenseScanData | null {
  const parsed = expenseScanDataSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

// The company of a job, when its data names one.
export function companyIdOf(data: unknown): string | null {
  const parsed = jobCompanySchema.safeParse(data);
  return parsed.success ? parsed.data.companyId : null;
}

// The company and the operation of the job of a long operation; null for a job without an operation.
export function operationOf(data: unknown): { readonly companyId: string; readonly operationId: string } | null {
  const parsed = operationJobSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

// The id of the job of `queue` for the day `today`: the same for every process, in the shape of a UUID.
export function dailyJobId(queue: string, today: string): string {
  const hex = createHash('sha256').update(`${queue}:${today}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

// pg-boss in the process of the api. Every process sends
// jobs; the one with `enabled` also takes them. A module gives the handler of each of its queues with `register`
// (common never imports a module), and main.ts calls `start` before the api takes requests and `stop` on SIGTERM.
@Injectable()
export class Jobs {
  private boss: PgBoss | null = null;
  // By the name of the queue; only `register` adds one, with a QueueName.
  private readonly handlers = new Map<QueueName, JobHandler>();
  // The day whose server-wide work this process has sent: only saves the two sends at every next login of the day.
  private dailySent: string | null = null;

  constructor(
    private readonly options: JobsOptions,
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  // The handler of a queue, given by its owner before `start`.
  register(queue: QueueName, handler: JobHandler): void {
    if (this.handlers.has(queue)) throw new Error(`The queue ${queue} already has a handler`);
    this.handlers.set(queue, handler);
  }

  // Creates the tables of pg-boss when they are missing (in the schema of the initial migration), gives every queue its
  // settings, and with `enabled` starts the schedules and the workers. It sends no job. An error here stops the start of
  // the api.
  async start(): Promise<void> {
    const { enabled } = this.options;
    // Every queue has its owner's handler before the jobs start: a queue nobody takes would only fill up.
    const unhandled = (Object.keys(QUEUES) as QueueName[]).filter((queue) => !this.handlers.has(queue));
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

    // By the clock, for a process that does not sleep (a paid plan). The start itself sends nothing, and a run
    // missed while the api slept is not sent at the start either: the work of the day starts at the first
    // login of the day (DailyWork, `sendDaily`).
    for (const { queue, cron } of SCHEDULES) await boss.schedule(queue, cron, null, { tz: SCHEDULE_TIME_ZONE });
    // A worker takes up to JOBS_BATCH_SIZE jobs with one question and asks again at once while it gets a full batch: the
    // work of the day of a workspace with hundreds of companies is over in seconds and holds no other company.
    // The jobs of a batch run one after another and each has its own outcome: one that failed is tried again by its
    // queue's settings, the others are done.
    for (const [queue, handler] of this.handlers) {
      await boss.work(
        queue,
        {
          includeMetadata: true,
          batchSize: JOBS_BATCH_SIZE,
          perJobResults: true,
          burstWhenBatchFull: true,
          pollingIntervalSeconds: this.options.pollingSeconds ?? JOBS_POLLING_SECONDS,
        },
        async (jobs) => {
          const outcomes: { id: string; status: 'completed' | 'failed'; output?: object }[] = [];
          for (const job of jobs) {
            const op = operationOf(job.data);
            try {
              if (op !== null) await this.withOperation(op, (tx, at) => operations.markRunning(tx, op.operationId, at));
              const result = await handler({ id: job.id, data: job.data, lastAttempt: isLastAttempt(job.retryCount, QUEUES[queue].retryLimit) });
              if (op !== null) {
                await this.withOperation(op, (tx, at) => operations.finish(tx, op.operationId, { status: 'succeeded', result }, at));
              }
              outcomes.push({ id: job.id, status: 'completed' });
            } catch (error) {
              // After the last attempt the operation is failed; before it, the job runs again.
              try {
                if (op !== null && isLastAttempt(job.retryCount, QUEUES[queue].retryLimit)) await this.failOperation(job.data);
              } catch (failError) {
                jobLog.error({ event: 'jobs.error', error: safeErrorText(failError) });
              }
              jobLog.warn({
                event: 'job.attempt-failed',
                queue,
                jobId: job.id,
                companyId: companyIdOf(job.data),
                attempt: job.retryCount + 1,
                error: safeErrorText(error),
              });
              outcomes.push({ id: job.id, status: 'failed', output: { message: safeErrorText(error) } });
            }
          }
          return outcomes;
        },
      );
    }
    jobLog.log({ event: 'jobs.started', message: 'Background jobs started', queues: [...this.handlers.keys()] });
  }

  // Takes no new job, waits for the running ones and closes the connections. A job that
  // is still cut off runs again after its limit; the handlers are idempotent.
  async stop(): Promise<void> {
    const boss = this.boss;
    this.boss = null;
    if (boss === null) return;
    await boss.stop({ graceful: true, timeout: STOP_TIMEOUT_MS });
    if (this.options.enabled) jobLog.log({ event: 'jobs.stopped', message: 'Background jobs stopped' });
  }

  // The work of the day of the whole server: one jobs.cleanup, one audit.partitions and one fx.rates for `today` (a
  // day in Sofia time), whoever asks first. The id of the job is made of the queue and the day, so a second send of
  // the day, also by another process or after a restart, adds nothing (pg-boss keeps a finished job for days).
  async sendDaily(today: string): Promise<void> {
    if (this.dailySent === today) return;
    const boss = this.started();
    for (const queue of DAILY_QUEUES) await boss.send(queue, null, { id: dailyJobId(queue, today) });
    this.dailySent = today;
  }

  // The PDF of the issued document `documentId` of the company of `tx` , made after
  // the commit and sent in the transaction of the issuing: a document that is not issued leaves no job. The job carries
  // only the two ids.
  async enqueueDocumentPdf(tx: JobTx, documentId: string): Promise<void> {
    const data: DocumentPdfData = { companyId: tx.companyId, documentId };
    await this.started().send('invoicing.pdf', data, {
      db: { executeSql: async (text, values) => ({ rows: await tx.query(text, values) }) },
    });
  }

  // The scan of the expense `documentId` of the company of `tx`, sent in the transaction of its upload: an upload that
  // is rolled back leaves no job. The job carries only the two ids.
  async enqueueExpenseScan(tx: JobTx, documentId: string): Promise<void> {
    const data: ExpenseScanData = { companyId: tx.companyId, documentId };
    await this.started().send('documents.scan', data, {
      db: { executeSql: async (text, values) => ({ rows: await tx.query(text, values) }) },
    });
  }

  // A failed attempt of a job of a long operation, the last one: the operation shows the error of its kind.
  private async failOperation(data: unknown): Promise<void> {
    const op = operationOf(data);
    if (op === null) return;
    await this.withOperation(op, (tx, at) =>
      operations.finish(tx, op.operationId, { status: 'failed', error: operationError() }, at),
    );
  }

  private async withOperation(
    op: { readonly companyId: string },
    work: (tx: operations.OperationTx, at: Date) => Promise<void>,
  ): Promise<void> {
    const at = this.clock.now();
    await this.db.withSystemCompanyTx(op.companyId, (tx) => work(tx, at));
  }

  private started(): PgBoss {
    if (this.boss === null) throw new Error('The background jobs are not started (Jobs.start)');
    return this.boss;
  }
}
