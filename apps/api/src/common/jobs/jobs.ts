import { periodSchema, uuidSchema } from '@invoicely/shared';
import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import type { QueryResultRow } from 'pg';
import { z } from 'zod';
import type { Clock } from '../clock/index.js';
import { type Database, uuidV7 } from '../db/index.js';
import { jobLog, safeErrorText } from './job-log.js';
import { isLastAttempt, operationError } from './operations.js';
import * as operations from './operations.repository.js';
import {
  DAILY_QUEUES,
  DEAD_LETTER_QUEUE,
  JOBS_BATCH_SIZE,
  JOBS_POLLING_SECONDS,
  type QueueName,
  QUEUES,
  SCHEDULE_TIME_ZONE,
  SCHEDULES,
  STOP_TIMEOUT_MS,
} from './queues.js';

export interface JobsOptions {
  // The address of the database for pg-boss: the session pooler, port 5432, never the transaction pooler
  // (ADR-013 "Връзката към базата").
  readonly databaseUrl: string;
  // This process takes the jobs (JOBS_ENABLED). Sending does not depend on it.
  readonly enabled: boolean;
  // checks.run starts this many seconds after the first change (CHECKS_DEBOUNCE_SECONDS; ADR-002 §6 правило 5).
  readonly checksDebounceSeconds: number;
  // How often a worker asks for jobs (JOBS_POLLING_SECONDS; pg-boss's default 2 s when not given).
  readonly pollingSeconds?: number;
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
// A handler may give back the result of its operation (ADR-002 §8: `result` of GET /companies/{companyId}/jobs/{jobId}).
export type JobHandler = (job: TakenJob) => Promise<unknown>;

// The data of a checks.run job: the company and the period ('YYYY-MM'), or null for the checks of the company itself.
export interface ChecksRunData {
  readonly companyId: string;
  readonly period: string | null;
}

// A job carries identifiers only (ADR-002 §6); they are read with the schemas of the contract (packages/shared).
const jobCompanySchema = z.object({ companyId: uuidSchema });
// The job of a long operation also carries the id of its operation (the jobId of the api).
const operationJobSchema = z.object({ companyId: uuidSchema, operationId: uuidSchema });
const checksRunDataSchema = z.object({ companyId: uuidSchema, period: periodSchema.nullable().default(null) });

const documentPdfDataSchema = z.object({ companyId: uuidSchema, documentId: uuidSchema });
export type DocumentPdfData = z.infer<typeof documentPdfDataSchema>;

// The data of an invoicing.pdf job as its handler reads it; null when it is not one (the handler then fails the job).
export function documentPdfDataOf(data: unknown): DocumentPdfData | null {
  const parsed = documentPdfDataSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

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

// The kind of the operation that refreshes a company (its queue), INV-86.
export const COMPANY_REFRESH = 'tasks.refresh';

// pg-boss in the process of the api (ADR-002 §3 `common/jobs`, §6; ADR-013 "В разработката"). Every process sends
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

  // The handler of a queue, given by its owner (ADR-011) before `start`.
  register(queue: QueueName, handler: JobHandler): void {
    if (this.handlers.has(queue)) throw new Error(`The queue ${queue} already has a handler`);
    this.handlers.set(queue, handler);
  }

  // Creates the tables of pg-boss when they are missing (in the schema of migration 0016), gives every queue its
  // settings, and with `enabled` starts the schedules and the workers. It sends no job. An error here stops the start of
  // the api.
  async start(): Promise<void> {
    const { enabled } = this.options;
    // Every queue has its owner's handler before the jobs start (ADR-011): a queue nobody takes would only fill up.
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

    // By the clock, for a process that does not sleep (a paid plan, ADR-013). The start itself sends nothing, and a run
    // missed while the api slept is not sent at the start either (INV-221 т. 5): the work of the day starts at the first
    // login of the day (DailyWork, `sendDaily`).
    for (const { queue, cron } of SCHEDULES) await boss.schedule(queue, cron, null, { tz: SCHEDULE_TIME_ZONE });
    // A worker takes up to JOBS_BATCH_SIZE jobs with one question and asks again at once while it gets a full batch: the
    // work of the day of a workspace with hundreds of companies (INV-221) is over in seconds and holds no other company.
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
            const op = queue === DEAD_LETTER_QUEUE ? null : operationOf(job.data);
            try {
              if (queue === DEAD_LETTER_QUEUE) await this.failOperation(job.sourceName ?? '', job.data);
              if (op !== null) await this.withOperation(op, (tx, at) => operations.markRunning(tx, op.operationId, at));
              const result = await handler({ id: job.id, data: job.data, sourceQueue: job.sourceName });
              if (op !== null) {
                await this.withOperation(op, (tx, at) => operations.finish(tx, op.operationId, { status: 'succeeded', result }, at));
              }
              outcomes.push({ id: job.id, status: 'completed' });
            } catch (error) {
              // INV-86 К13: after the last attempt the operation is failed; before it, the job runs again.
              try {
                if (op !== null && isLastAttempt(job.retryCount, QUEUES[queue].retryLimit)) await this.failOperation(queue, job.data);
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

  // ADR-013 "Спиране без загуба": takes no new job, waits for the running ones and closes the connections. A job that
  // is still cut off runs again after its limit; the handlers are idempotent.
  async stop(): Promise<void> {
    const boss = this.boss;
    this.boss = null;
    if (boss === null) return;
    await boss.stop({ graceful: true, timeout: STOP_TIMEOUT_MS });
    if (this.options.enabled) jobLog.log({ event: 'jobs.stopped', message: 'Background jobs stopped' });
  }

  // The refresh of the deadlines, the tasks and the state of the company of `tx` (ADR-010 "Една точка пуска проверките";
  // ADR-002 §5, §6), in the transaction of the change: a company that is not created leaves no refresh. It makes the
  // operation (the jobId) and its job tasks.refresh; while a refresh of the company is queued or running, it gives back
  // that one's jobId and sends nothing (INV-86 К12). `requestedBy` is the user, or null for the system (the night).
  async enqueueCompanyRefresh(tx: JobTx, requestedBy: string | null): Promise<string> {
    const running = await operations.activeOperationId(tx, COMPANY_REFRESH);
    if (running !== null) return running;
    const at = this.clock.now();
    const id = uuidV7(at.getTime());
    if (!(await operations.insertOperation(tx, { id, kind: COMPANY_REFRESH, requestedBy, at }))) {
      // Another transaction made one in the meantime and has committed it.
      const other = await operations.activeOperationId(tx, COMPANY_REFRESH);
      if (other !== null) return other;
      throw new Error('tasks.refresh: the operation of the refresh was not created');
    }
    const sent = await this.started().send(
      COMPANY_REFRESH,
      { companyId: tx.companyId, operationId: id },
      {
        singletonKey: `${tx.companyId}:company`,
        db: { executeSql: async (text, values) => ({ rows: await tx.query(text, values) }) },
      },
    );
    if (sent === null) throw new Error('tasks.refresh: a job of the company is already in the queue without its operation');
    return id;
  }

  // The operation of `kind` of the company that is queued or running, else null (the state of a company, INV-86 К12).
  async activeOperationId(tx: JobTx, kind: string): Promise<string | null> {
    return operations.activeOperationId(tx, kind);
  }

  // The work of the day of the whole server (INV-221 т. 4): one jobs.cleanup and one audit.partitions for `today` (a
  // day in Sofia time), whoever asks first. The id of the job is made of the queue and the day, so a second send of
  // the day, also by another process or after a restart, adds nothing (pg-boss keeps a finished job for days).
  async sendDaily(today: string): Promise<void> {
    if (this.dailySent === today) return;
    const boss = this.started();
    for (const queue of DAILY_QUEUES) await boss.send(queue, null, { id: dailyJobId(queue, today) });
    this.dailySent = today;
  }

  // Sends a job of a queue that runs by the clock now, for the routes of the test stack (INV-86 К15: "тестът я вика
  // направо"), with the data the route gives (null as the schedule sends it).
  async sendNow(queue: (typeof SCHEDULES)[number]['queue'], data: object | null = null): Promise<void> {
    await this.started().send(queue, data);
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

  // The PDF of the issued document `documentId` of the company of `tx` (INV-219; ADR-009 §2 "PDF се прави след
  // commit"), sent in the transaction of the issuing: a document that is not issued leaves no job. The job carries
  // only the two ids (ADR-002 §6 правило 1).
  async enqueueDocumentPdf(tx: JobTx, documentId: string): Promise<void> {
    const data: DocumentPdfData = { companyId: tx.companyId, documentId };
    await this.started().send('invoicing.pdf', data, {
      db: { executeSql: async (text, values) => ({ rows: await tx.query(text, values) }) },
    });
  }

  // A failed attempt of a job of a long operation, the last one: the operation shows the error of its kind (ADR-001 §11).
  // From the dead letter queue too, for a job that ran out of its time (pg-boss fails it without the handler).
  private async failOperation(queue: string, data: unknown): Promise<void> {
    const op = operationOf(data);
    if (op === null) return;
    await this.withOperation(op, (tx, at) =>
      operations.finish(tx, op.operationId, { status: 'failed', error: operationError(queue) }, at),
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
