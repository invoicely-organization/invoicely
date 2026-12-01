import { Injectable } from '@nestjs/common';
import { COMPANY_MISSING_INVOICE_DATA, companyMissingInvoiceData } from '@invoicely/domain/checks';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { type CompanyTx, Database, type SystemCompanyTx, uuidV7 } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { withIdempotency } from '../../common/idempotency/index.js';
import { type ChecksRunData, checksRunDataOf, companyIdOf, jobLog, type TakenJob } from '../../common/jobs/index.js';
import { companiesQueries } from '../companies/index.js';
import { TasksService } from '../tasks/index.js';
import * as repository from './checks.repository.js';
import { type Reconciliation, reconcileFindings } from './findings-reconcile.js';

// A finding as the api returns it (ADR-002 §9 "Находки"). `message` is the text the screen shows as it is; `severity`
// is shown next to it in words (ADR-001 §16).
export interface FindingView {
  readonly id: string;
  readonly checkCode: string;
  readonly severity: repository.FindingRow['severity'];
  readonly source: repository.FindingRow['source'];
  readonly status: repository.FindingRow['status'];
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
  readonly entityType: string;
  readonly entityId: string;
  readonly period: string | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

// The checks on the level of the company (an empty period). Every stage adds its checks, here or for a period.
const COMPANY_CHECK_CODES: readonly string[] = [COMPANY_MISSING_INVOICE_DATA];

// ADR-010 "Тежест": the finding of a background job that failed after its last attempt: a warning from a rule.
const JOB_FAILED = 'job.failed';
// The text of that finding, by the queue the job failed in. A queue without a text here gets only the line in the log.
const JOB_FAILED_MESSAGES: Readonly<Record<string, string>> = {
  'checks.run': 'Автоматичната проверка на фирмата не мина',
};

// The key of the job.failed finding of a queue for a company and a period: the same failure again is the same finding.
function jobFailedKey(queue: string, period: string | null): { checkCode: string; fingerprint: string } {
  return { checkCode: JOB_FAILED, fingerprint: `${queue}:${period ?? 'company'}` };
}

function view(row: repository.FindingRow): FindingView {
  return {
    id: row.id,
    checkCode: row.checkCode,
    severity: row.severity,
    source: row.source,
    status: row.status,
    message: row.message,
    details: row.details,
    entityType: row.entityType,
    entityId: row.entityId,
    period: row.period,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class ChecksService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly tasks: TasksService,
  ) {}

  // The handler of checks.run (ADR-010): runs the checks of the company and the period and reconciles what they return
  // with the stored findings by the four rules. Idempotent: a second run of the same data changes nothing. A run that
  // passes also closes the job.failed finding of an earlier run that did not.
  async run({ companyId, period }: ChecksRunData): Promise<void> {
    const at = this.clock.now();
    await this.db.withSystemCompanyTx(companyId, async (tx) => {
      await repository.lockRun(tx, period);
      const ranCheckCodes = period === null ? COMPANY_CHECK_CODES : [];
      const drafts = period === null ? await this.companyDrafts(tx) : [];
      // The company is gone from the view of the job: nothing to check.
      if (drafts === null) return;
      const existing = await repository.findStored(tx, {
        checkCodes: ranCheckCodes,
        period,
        jobFailed: jobFailedKey('checks.run', period),
      });
      await this.apply(tx, reconcileFindings({ ranCheckCodes: [...ranCheckCodes, JOB_FAILED], existing, drafts }), at);
      // ADR-010 "Задачи"; ADR-011: the run ends with handing the findings over to tasks and the refresh of the company
      // (INV-86 К6, К9: a changed company shows its deadlines and tasks within a minute). The deadlines depend only on
      // the data of the company, whose every change runs the checks of the company (enqueueChecks with no period), so
      // only that run refreshes them; a run of a month hands over its findings.
      await this.handOver(tx);
      if (period === null) await this.tasks.refreshInTx(tx);
    });
  }

  // The handler of checks.dead-letter (ADR-002 §6 правило 3): a job that failed its last attempt. The line in the log
  // is what the alarm reads (ADR-013): the queue and the company, no names. When the job was about a company and its
  // queue has a text, the company gets the finding job.failed; a dismissed one stays dismissed (правило 2).
  async jobFailed(job: TakenJob): Promise<void> {
    const queue = job.sourceQueue ?? 'unknown';
    const companyId = companyIdOf(job.data);
    jobLog.error({ event: 'job.dead-letter', message: 'A background job failed after its last attempt', queue, jobId: job.id, companyId });
    const message = JOB_FAILED_MESSAGES[queue];
    if (companyId === null || message === undefined) return;
    const period = checksRunDataOf(job.data)?.period ?? null;
    const key = jobFailedKey(queue, period);
    const at = this.clock.now();
    await this.db.withSystemCompanyTx(companyId, async (tx) => {
      await repository.lockRun(tx, period);
      const draft: repository.NewFinding = {
        ...key,
        entityType: 'company',
        entityId: companyId,
        period,
        severity: 'warning',
        source: 'rule',
        message,
        details: { queue },
      };
      const existing = await repository.findStored(tx, { checkCodes: [], period, jobFailed: key });
      await this.apply(tx, reconcileFindings({ ranCheckCodes: [], existing, drafts: [draft] }), at);
      await this.handOver(tx);
    });
  }

  // GET /companies/{companyId}/findings: the open findings of the company; the guard checked the access. The log of all
  // findings with filters comes with M11.
  async listOpen(user: AuthUser, companyId: string): Promise<FindingView[]> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => (await repository.listOpen(tx)).map(view));
  }

  // POST /companies/{companyId}/findings/{id}/dismiss (ADR-002 §8, §9; ADR-010 "Отхвърлянето иска причина"): the open
  // finding becomes dismissed with the reason, who and when. The same key and body return the first answer, so a
  // double click dismisses once (К12). Another version, or a finding that is not open any more, is 409 VERSION_CONFLICT
  // with the finding as it is now.
  async dismiss(
    user: AuthUser,
    companyId: string,
    findingId: string,
    input: { reason: string; version: number },
    key: string,
  ): Promise<unknown> {
    const at = this.clock.now();
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const action = `POST /companies/${companyId}/findings/${findingId}/dismiss`;
      return withIdempotency(tx, { key, action, body: input, companyId, at }, 200, async () => {
        const before = await this.find(tx, findingId);
        const dismissed = await repository.dismissFinding(tx, { id: findingId, ...input, at });
        // INV-86 К9: a finding marked „Наред е“ closes its task, in the same transaction.
        if (dismissed) await this.handOver(tx);
        if (!dismissed) {
          throw new AppError({
            code: 'VERSION_CONFLICT',
            status: 409,
            message: 'Находката е променена. Нищо не е записано.',
            details: { current: view(before) },
          });
        }
        return view(await this.find(tx, findingId));
      });
    });
  }

  // A finding of another company is not there for this one (the query and RLS keep to the company of the address).
  private async find(tx: CompanyTx, findingId: string): Promise<repository.FindingRow> {
    const row = await repository.findFinding(tx, findingId);
    if (row === null) throw new AppError({ code: 'NOT_FOUND', status: 404, message: 'Находката не е намерена' });
    return row;
  }

  // ADR-010 "Задачи": the open findings of the company go to tasks, which keeps one task per finding that makes one.
  private async handOver(tx: CompanyTx | SystemCompanyTx): Promise<void> {
    const open = await repository.listOpen(tx);
    await this.tasks.applyFindings(
      tx,
      open.map((f) => ({ id: f.id, checkCode: f.checkCode, severity: f.severity, message: f.message, period: f.period })),
    );
  }

  // What the checks of the company return now; null when the company is not there.
  private async companyDrafts(tx: SystemCompanyTx): Promise<repository.NewFinding[] | null> {
    const company = await companiesQueries.invoiceData(tx);
    if (company === null) return null;
    return companyMissingInvoiceData.run({ companyId: tx.companyId, period: null, company });
  }

  private async apply(tx: SystemCompanyTx, plan: Reconciliation<repository.NewFinding>, at: Date): Promise<void> {
    for (const draft of plan.create) {
      await repository.insertFinding(tx, { ...draft, id: uuidV7(at.getTime()), at, createdBy: null });
    }
    for (const { id, draft } of plan.update) await repository.refreshOpenFinding(tx, id, draft, at);
    await repository.autoCloseFindings(tx, plan.autoClose, at);
  }
}
