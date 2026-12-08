import { Injectable } from '@nestjs/common';
import type { CompanyState, DeadlineList, FindingSeverity, RefreshResult, TaskList } from '@invoicely/shared';
import {
  companyDeadlines,
  companyReminders,
  type CompanyDeadlineFacts,
  daysUntil,
  deadlineUrgency,
  type DeadlineRuleVersion,
  LEGAL_DEADLINE_CODES,
  sofiaDate,
} from '@invoicely/domain/calendar';
import { type CompanySummary, compareTasks, companySummary, findingMakesTask, taskPriority } from '@invoicely/domain/tasks';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { type CompanyTx, Database, type SystemCompanyTx, type SystemTx, uuidV7 } from '../../common/db/index.js';
import { withIdempotency } from '../../common/idempotency/index.js';
import { COMPANY_REFRESH, Jobs } from '../../common/jobs/index.js';
import { companiesQueries } from '../companies/index.js';
import { PeriodsService, periodsQueries } from '../periods/index.js';
import { noCompanyAccess } from '../workspaces/index.js';
import { CLOSED_REASON_CAUSE_GONE, planTasks } from './task-sync.js';
import * as repository from './tasks.repository.js';

type Tx = CompanyTx | SystemCompanyTx;

// An open finding as module checks hands it over at the end of a run or a dismissal (ADR-010: "checks му подава
// промените в находките в края на всяко изпълнение"): only what a task needs.
export interface OpenFinding {
  readonly id: string;
  readonly checkCode: string;
  readonly severity: FindingSeverity;
  readonly message: string;
  readonly period: string | null;
}

// The scenarios of module tasks (ADR-010 "Задачи"; ADR-002 §6, §9; INV-86, INV-88); the only writer of deadlines, tasks
// and company_states (ADR-011).
@Injectable()
export class TasksService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly jobs: Jobs,
    private readonly periods: PeriodsService,
  ) {}

  // The handler of tasks.refresh: the refresh in the transaction of the system; its result is the result of the
  // operation (GET /companies/{companyId}/jobs/{jobId}).
  async refresh(companyId: string): Promise<RefreshResult> {
    const refreshedAt = await this.db.withSystemCompanyTx(companyId, (tx) => this.refreshInTx(tx));
    return { refreshedAt: refreshedAt.toISOString() };
  }

  // The deadlines, their tasks and the time of the company (ADR-002 §6 `tasks.refresh`): the month after the current
  // one (ADR-005 §1, ensureNextMonth); the legal deadlines from the month of the start date to 3 months ahead, by the
  // rules and the non-working days (INV-81), each with the version of its rule; the ones that no longer apply dropped;
  // one open task per open deadline; then company_states: refreshed_at and the state of the company for the dashboard
  // (INV-88). Idempotent: a second run with the same data changes nothing but the time (К15). Also called at the end of
  // checks.run, in its transaction.
  async refreshInTx(tx: Tx): Promise<Date> {
    await repository.lockRefresh(tx);
    const at = this.clock.now();
    await this.periods.ensureNextMonth(tx);
    const facts = await companiesQueries.deadlineFacts(tx);
    if (facts !== null) {
      const computed = companyDeadlines({ ...(await this.reference(tx)), company: facts, today: sofiaDate(at) });
      const rows = await repository.upsertDeadlines(
        tx,
        computed.map((d) => ({ id: uuidV7(at.getTime()), ruleCode: d.ruleCode, ruleId: d.ruleId, period: d.period, dueDate: d.dueDate })),
        at,
      );
      await repository.dropOtherDeadlines(tx, rows.map((r) => r.id), at);
      await this.syncDeadlineTasks(tx, rows, at);
    }
    await repository.touchRefreshed(tx, at, await this.summary(tx, at));
    return at;
  }

  // ADR-010 "Задачи" т. 2: one task per open finding that is blocking, critical or a warning; the task of a finding that
  // is closed, resolved or dismissed is closed with "причината изчезна" (К9). `open` is every open finding of the
  // company, in the transaction of checks (its run or the dismissal).
  async applyFindings(tx: Tx, open: readonly OpenFinding[]): Promise<void> {
    const at = this.clock.now();
    const tasking = open.filter((f) => findingMakesTask(f.severity));
    const plan = planTasks(await repository.openTasks(tx, 'finding'), tasking.map((f) => f.id));
    await repository.closeTasks(tx, plan.close, CLOSED_REASON_CAUSE_GONE, at);
    for (const f of tasking) {
      const priority = taskPriority({ kind: 'finding', severity: f.severity });
      if (plan.create.includes(f.id)) {
        await repository.insertTask(
          tx,
          {
            id: uuidV7(at.getTime()),
            kind: 'finding',
            // A check of the company has no period; the stream of a period has no legal deadline in M1 (ADR-010).
            period: f.period,
            title: f.message,
            dueDate: null,
            priority,
            severity: f.severity,
            checkCode: f.checkCode,
            deadlineId: null,
            findingId: f.id,
          },
          at,
        );
      } else {
        await repository.syncFindingTask(tx, f.id, { title: f.message, severity: f.severity, priority }, at);
      }
    }
    // INV-88: a finding changes the state of the company on the dashboard at once, not only at the next refresh.
    await repository.writeState(tx, at, await this.summary(tx, at));
  }

  // The handler of tasks.nightly (ADR-002 §6): for every company, one tasks.refresh and the checks of its open periods,
  // each company in its own transaction (ADR-002 §5: "Нощните задачи вървят по една на фирма"). `only` limits it to
  // some companies: only the route of the test stack sends it (common/jobs, TestJobsController).
  async nightly(only: readonly string[] | null = null): Promise<void> {
    const all = await this.db.withSystemTx((tx: SystemTx) => companiesQueries.idsForJobs(tx));
    const ids = only === null ? all : all.filter((id) => only.includes(id));
    for (const companyId of ids) {
      await this.db.withSystemCompanyTx(companyId, async (tx) => {
        await this.enqueueAll(tx, null);
      });
    }
  }

  // The work of the day of one workspace (INV-221 т. 3; DailyWork of common/jobs, at the first GET /me of the day):
  // for every company of the workspace that was not refreshed today, one tasks.refresh and the checks of its open
  // periods, each company in its own transaction, as the night does. A company whose refresh already waits or runs is
  // left alone, so a second login of the day sends nothing.
  async daily(workspaceId: string, today: string): Promise<void> {
    const ids = await this.db.withSystemTx(async (tx: SystemTx) => {
      const all = await companiesQueries.idsOfWorkspaceForJobs(tx, workspaceId);
      const done = await repository.refreshedOn(tx, all, today);
      return all.filter((id) => !done.has(id));
    });
    for (const companyId of ids) {
      await this.db.withSystemCompanyTx(companyId, async (tx) => {
        if ((await this.jobs.activeOperationId(tx, COMPANY_REFRESH)) !== null) return;
        await this.enqueueAll(tx, null, 'tasks.daily');
      });
    }
  }

  // POST /companies/{companyId}/refresh, „Провери сега“ (ADR-002 §9; ADR-010 "Една точка пуска проверките"): the checks
  // of the open periods (and of the company) and the refresh; 202 with the jobId of the refresh, or of the one that is
  // queued or running (К12). The same key and body give back the first answer.
  async requestRefresh(user: AuthUser, companyId: string, key: string): Promise<unknown> {
    const at = this.clock.now();
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const action = `POST /companies/${companyId}/refresh`;
      return withIdempotency(tx, { key, action, body: {}, companyId, at }, 202, async () => ({
        jobId: await this.enqueueAll(tx, user.id),
      }));
    });
  }

  // GET /companies/{companyId}/deadlines: the deadlines with the days to them (counted here, ADR-001 §6) and the
  // reminders (К7); the guard checked the access.
  async listDeadlines(user: AuthUser, companyId: string): Promise<DeadlineList> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const today = sofiaDate(this.clock.now());
      const items = (await repository.listDeadlines(tx)).map((d) => {
        const daysLeft = daysUntil(today, d.dueDate);
        return {
          id: d.id,
          ruleCode: d.ruleCode,
          period: d.period,
          dueDate: d.dueDate,
          daysLeft,
          urgency: deadlineUrgency(daysLeft),
        };
      });
      const facts = await this.facts(tx);
      const reminders = companyReminders({ ...(await this.reference(tx)), company: facts, today }).map((r) => ({
        ruleCode: r.ruleCode,
        period: r.period,
        dueDate: r.dueDate,
      }));
      return { items, nextCursor: null, reminders };
    });
  }

  // GET /companies/{companyId}/tasks: the open tasks in the order of ADR-010 (by due date, the ones without one last;
  // then priority; then severity).
  async listTasks(user: AuthUser, companyId: string): Promise<TaskList> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const today = sofiaDate(this.clock.now());
      const items = (await repository.listOpenTasks(tx))
        // Two deadlines of one day keep the order of the rules (ДДС before обр. 1 и обр. 6).
        .map((t) => ({ t, rank: t.ruleCode === null ? 0 : LEGAL_DEADLINE_CODES.indexOf(t.ruleCode) }))
        .sort((a, b) =>
          compareTasks(
            { dueDate: a.t.dueDate, priority: a.t.priority, severity: a.t.severity, rank: a.rank },
            { dueDate: b.t.dueDate, priority: b.t.priority, severity: b.t.severity, rank: b.rank },
          ),
        )
        .map(({ t }) => {
          const daysLeft = t.dueDate === null ? null : daysUntil(today, t.dueDate);
          return {
            id: t.id,
            kind: t.kind,
            priority: t.priority,
            period: t.period,
            dueDate: t.dueDate,
            daysLeft,
            urgency: daysLeft === null ? null : deadlineUrgency(daysLeft),
            ruleCode: t.kind === 'deadline' ? t.ruleCode : null,
            checkCode: t.checkCode,
            message: t.kind === 'finding' ? t.title : null,
            severity: t.severity,
          };
        });
      return { items, nextCursor: null };
    });
  }

  // GET /companies/{companyId}/state: the time of the last refresh and the refresh that is queued or running.
  async state(user: AuthUser, companyId: string): Promise<CompanyState> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const refreshedAt = await repository.refreshedAt(tx);
      return {
        refreshedAt: refreshedAt === null ? null : refreshedAt.toISOString(),
        refreshJobId: await this.jobs.activeOperationId(tx, COMPANY_REFRESH),
      };
    });
  }

  // The checks of the company and of its open periods, and its refresh (ADR-010 "Една точка пуска проверките").
  private async enqueueAll(
    tx: Tx,
    requestedBy: string | null,
    reason: string = requestedBy === null ? 'tasks.nightly' : 'company.refresh',
  ): Promise<string> {
    await this.jobs.enqueueChecks(tx, null, reason);
    for (const period of await periodsQueries.openPeriods(tx)) await this.jobs.enqueueChecks(tx, period, reason);
    return this.jobs.enqueueCompanyRefresh(tx, requestedBy);
  }

  private async syncDeadlineTasks(tx: Tx, deadlines: readonly repository.DeadlineRow[], at: Date): Promise<void> {
    // A submitted deadline has no open task (INV-89 closes it); the open ones each have one.
    const open = deadlines.filter((d) => d.status === 'open');
    const plan = planTasks(await repository.openTasks(tx, 'deadline'), open.map((d) => d.id));
    await repository.closeTasks(tx, plan.close, CLOSED_REASON_CAUSE_GONE, at);
    for (const d of open.filter((x) => plan.create.includes(x.id))) {
      await repository.insertTask(
        tx,
        {
          id: uuidV7(at.getTime()),
          kind: 'deadline',
          period: d.period,
          title: null,
          dueDate: d.dueDate,
          priority: taskPriority({ kind: 'deadline', severity: null }),
          severity: null,
          checkCode: null,
          deadlineId: d.id,
          findingId: null,
        },
        at,
      );
    }
    await repository.syncDeadlineTaskDates(tx, at);
  }

  // The state of the company for the dashboard, its next action and the counts (INV-88; ADR-001 §8), from its open
  // deadlines and finding tasks of this transaction. The documents to review come with M3 (0 in M1).
  private async summary(tx: Tx, at: Date): Promise<CompanySummary> {
    return companySummary({
      today: sofiaDate(at),
      deadlines: await repository.openDeadlines(tx),
      findings: await repository.openFindingCounts(tx),
      documentsToReview: 0,
    });
  }

  private async reference(tx: Tx): Promise<{ rules: DeadlineRuleVersion[]; holidays: string[] }> {
    return { rules: await periodsQueries.deadlineRules(tx), holidays: await periodsQueries.holidays(tx) };
  }

  private async facts(tx: CompanyTx): Promise<CompanyDeadlineFacts> {
    const facts = await companiesQueries.deadlineFacts(tx);
    if (facts === null) throw noCompanyAccess();
    return facts;
  }
}
