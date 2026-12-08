import { DEADLINE_RULE_CODES, type DeadlineRuleCode, type FindingSeverity, type TaskKind, type TaskPriority } from '@invoicely/shared';
import type { DeadlineStatus, TaskClosedReason } from '@invoicely/db/tasks';
import type { CompanySummary, FindingCounts, OpenDeadline } from '@invoicely/domain/tasks';
import type { CompanyTx, SystemCompanyTx, SystemTx } from '../../common/db/index.js';

// The queries of module tasks on its tables deadlines, tasks and company_states (ADR-011; ADR-003 §17), private to the
// module. Every query is of the company of the transaction (a user with an access to it, or the system).
type Tx = CompanyTx | SystemCompanyTx;

// Two refreshes of one company (the job and the end of checks.run) wait for each other here.
export async function lockRefresh(tx: Tx): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.tasks-refresh:' || $1, 0))", [tx.companyId]);
}

export interface NewDeadline {
  readonly id: string;
  readonly ruleCode: string;
  readonly ruleId: string;
  readonly period: string;
  readonly dueDate: string;
}

export interface DeadlineRow {
  readonly id: string;
  readonly ruleCode: string;
  readonly period: string;
  readonly dueDate: string;
  readonly status: DeadlineStatus;
}

// The deadlines that apply now: one row per company, rule and month; a dropped one that applies again is open again;
// the version of the rule and the date follow the rules. Gives back every one of them, new or not.
export async function upsertDeadlines(tx: Tx, rows: readonly NewDeadline[], at: Date): Promise<DeadlineRow[]> {
  if (rows.length === 0) return [];
  return tx.query<DeadlineRow>(
    `insert into app.deadlines (id, created_at, updated_at, company_id, rule_code, deadline_rule_id, period, due_date)
     select r.id, $6, $6, $7, r.rule_code, r.rule_id, r.period, r.due_date
       from unnest($1::uuid[], $2::text[], $3::uuid[], $4::text[], $5::date[]) as r (id, rule_code, rule_id, period, due_date)
     on conflict (company_id, rule_code, period) do update
       set deadline_rule_id = excluded.deadline_rule_id,
           due_date = excluded.due_date,
           status = case when app.deadlines.status = 'dropped' then 'open' else app.deadlines.status end,
           updated_at = excluded.updated_at
     returning id::text as id, rule_code as "ruleCode", period, due_date::text as "dueDate", status`,
    [
      rows.map((r) => r.id),
      rows.map((r) => r.ruleCode),
      rows.map((r) => r.ruleId),
      rows.map((r) => r.period),
      rows.map((r) => r.dueDate),
      at,
      tx.companyId,
    ],
  );
}

// The open deadlines that no longer apply (the VAT registration, "Има служители" or the start date changed): dropped.
export async function dropOtherDeadlines(tx: Tx, keep: readonly string[], at: Date): Promise<void> {
  await tx.query(
    `update app.deadlines set status = 'dropped', updated_at = $3
      where company_id = $1 and status = 'open' and not (id = any($2::uuid[]))`,
    [tx.companyId, keep, at],
  );
}

export interface DeadlineView {
  readonly id: string;
  // The rows are written only from LEGAL_DEADLINE_CODES of packages/domain (the same codes as DEADLINE_RULE_CODES).
  readonly ruleCode: DeadlineRuleCode;
  readonly period: string;
  readonly dueDate: string;
}

// „Срокове“: the deadlines that apply (not dropped), by due date, on one day in the order of the rules
// (DEADLINE_RULE_CODES: ДДС before обр. 1 и обр. 6).
export async function listDeadlines(tx: Tx): Promise<DeadlineView[]> {
  return tx.query<DeadlineView>(
    `select id::text as id, rule_code as "ruleCode", period, due_date::text as "dueDate"
       from app.deadlines where company_id = $1 and status <> 'dropped'
      order by due_date, array_position($2::text[], rule_code), period`,
    [tx.companyId, DEADLINE_RULE_CODES],
  );
}

export interface OpenTaskCause {
  readonly id: string;
  readonly causeId: string;
}

export async function openTasks(tx: Tx, kind: TaskKind): Promise<OpenTaskCause[]> {
  return tx.query<OpenTaskCause>(
    `select id::text as id, coalesce(deadline_id, finding_id)::text as "causeId"
       from app.tasks where company_id = $1 and kind = $2 and status = 'open'`,
    [tx.companyId, kind],
  );
}

export interface NewTask {
  readonly id: string;
  readonly kind: TaskKind;
  readonly period: string | null;
  readonly title: string | null;
  readonly dueDate: string | null;
  readonly priority: TaskPriority;
  readonly severity: FindingSeverity | null;
  readonly checkCode: string | null;
  readonly deadlineId: string | null;
  readonly findingId: string | null;
}

// A new open task; nothing when its cause already has one (another refresh made it).
export async function insertTask(tx: Tx, task: NewTask, at: Date): Promise<void> {
  await tx.query(
    `insert into app.tasks (id, created_at, updated_at, company_id, kind, period, title, due_date, priority, severity,
       check_code, deadline_id, finding_id)
     values ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     on conflict do nothing`,
    [
      task.id,
      at,
      tx.companyId,
      task.kind,
      task.period,
      task.title,
      task.dueDate,
      task.priority,
      task.severity,
      task.checkCode,
      task.deadlineId,
      task.findingId,
    ],
  );
}

export async function closeTasks(tx: Tx, ids: readonly string[], reason: TaskClosedReason, at: Date): Promise<void> {
  if (ids.length === 0) return;
  await tx.query(
    `update app.tasks set status = 'closed', closed_reason = $3, closed_at = $4, updated_at = $4, version = version + 1
      where company_id = $1 and id = any($2::uuid[]) and status = 'open'`,
    [tx.companyId, ids, reason, at],
  );
}

// The open deadline tasks follow the date of their deadline (a new version of a rule).
export async function syncDeadlineTaskDates(tx: Tx, at: Date): Promise<void> {
  await tx.query(
    `update app.tasks t set due_date = d.due_date, updated_at = $2, version = t.version + 1
       from app.deadlines d
      where t.company_id = $1 and t.status = 'open' and t.deadline_id = d.id and t.due_date is distinct from d.due_date`,
    [tx.companyId, at],
  );
}

// The open finding tasks follow the text and the severity of their finding.
export async function syncFindingTask(
  tx: Tx,
  findingId: string,
  f: { readonly title: string; readonly severity: FindingSeverity; readonly priority: TaskPriority },
  at: Date,
): Promise<void> {
  await tx.query(
    `update app.tasks set title = $3, severity = $4, priority = $5, updated_at = $6, version = version + 1
      where company_id = $1 and finding_id = $2 and status = 'open'
        and (title is distinct from $3 or severity is distinct from $4 or priority is distinct from $5)`,
    [tx.companyId, findingId, f.title, f.severity, f.priority, at],
  );
}

export interface TaskRow {
  readonly id: string;
  readonly kind: TaskKind;
  readonly priority: TaskPriority;
  readonly period: string | null;
  readonly dueDate: string | null;
  readonly title: string | null;
  readonly severity: FindingSeverity | null;
  readonly checkCode: string | null;
  readonly ruleCode: DeadlineRuleCode | null;
}

// The open tasks of the company, with the rule of their deadline. The order is the service's (ADR-010).
export async function listOpenTasks(tx: Tx): Promise<TaskRow[]> {
  return tx.query<TaskRow>(
    `select t.id::text as id, t.kind, t.priority, t.period, t.due_date::text as "dueDate", t.title, t.severity,
            t.check_code as "checkCode", d.rule_code as "ruleCode"
       from app.tasks t left join app.deadlines d on d.id = t.deadline_id
      where t.company_id = $1 and t.status = 'open'
      order by t.created_at, t.id`,
    [tx.companyId],
  );
}

// What the state of the company for the dashboard is counted from (INV-88; ADR-001 §8): its legal deadlines without a
// submission, and its open finding tasks by severity (ADR-010 "Задачи" т. 2: blocking, critical, warning).
export async function openDeadlines(tx: Tx): Promise<OpenDeadline[]> {
  return tx.query<OpenDeadline>(
    `select rule_code as "ruleCode", period, due_date::text as "dueDate"
       from app.deadlines where company_id = $1 and status = 'open'`,
    [tx.companyId],
  );
}

export async function openFindingCounts(tx: Tx): Promise<FindingCounts> {
  const rows = await tx.query<FindingCounts>(
    `select count(*) filter (where severity = 'blocking')::int as blocking,
            count(*) filter (where severity = 'critical')::int as critical,
            count(*) filter (where severity = 'warning')::int as warning
       from app.tasks where company_id = $1 and kind = 'finding' and status = 'open'`,
    [tx.companyId],
  );
  return rows[0] ?? { blocking: 0, critical: 0, warning: 0 };
}

function stateValues(tx: Tx, s: CompanySummary, at: Date): unknown[] {
  return [
    tx.companyId,
    at,
    s.state,
    s.nextAction?.kind ?? null,
    s.nextAction?.period ?? null,
    s.nextDueDate,
    s.blockingFindings,
    s.criticalFindings,
    s.warningFindings,
    s.documentsToReview,
  ];
}

const STATE_COLUMNS = `state, next_action_kind, next_action_period, next_due_date, blocking_findings, critical_findings,
  warning_findings, documents_to_review`;
const STATE_UPDATES = `state = excluded.state, next_action_kind = excluded.next_action_kind,
  next_action_period = excluded.next_action_period, next_due_date = excluded.next_due_date,
  blocking_findings = excluded.blocking_findings, critical_findings = excluded.critical_findings,
  warning_findings = excluded.warning_findings, documents_to_review = excluded.documents_to_review`;

// The end of a refresh (tasks.refresh): the time of the last refresh of the company (company_states.refreshed_at, the
// "Последна проверка" of the screens) and its state for the dashboard, in one write.
export async function touchRefreshed(tx: Tx, at: Date, summary: CompanySummary): Promise<void> {
  await tx.query(
    `insert into app.company_states (company_id, updated_at, ${STATE_COLUMNS}, refreshed_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $2)
     on conflict (company_id) do update set refreshed_at = excluded.refreshed_at, updated_at = excluded.updated_at,
       ${STATE_UPDATES}`,
    stateValues(tx, summary, at),
  );
}

// The state of the company for the dashboard after a change of its findings (a run of the checks, „Наред е“): written
// only when it changed; the time of the last refresh stays.
export async function writeState(tx: Tx, at: Date, summary: CompanySummary): Promise<void> {
  await tx.query(
    `insert into app.company_states (company_id, updated_at, ${STATE_COLUMNS})
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (company_id) do update set updated_at = excluded.updated_at, ${STATE_UPDATES}
     where (app.company_states.state, app.company_states.next_action_kind, app.company_states.next_action_period,
            app.company_states.next_due_date, app.company_states.blocking_findings, app.company_states.critical_findings,
            app.company_states.warning_findings, app.company_states.documents_to_review)
       is distinct from (excluded.state, excluded.next_action_kind, excluded.next_action_period, excluded.next_due_date,
            excluded.blocking_findings, excluded.critical_findings, excluded.warning_findings, excluded.documents_to_review)`,
    stateValues(tx, summary, at),
  );
}

export async function refreshedAt(tx: Tx): Promise<Date | null> {
  const rows = await tx.query<{ refreshedAt: Date | null }>(
    'select refreshed_at as "refreshedAt" from app.company_states where company_id = $1',
    [tx.companyId],
  );
  return rows[0]?.refreshedAt ?? null;
}

// INV-221 т. 3: the companies of a workspace that were not refreshed on `today` (a day in Sofia time) or never; only a
// transaction of the system, through the function of migration 0027 (RLS shows the system no company without
// app.company_id).
export async function staleCompanyIds(tx: SystemTx, workspaceId: string, today: string): Promise<string[]> {
  const rows = await tx.query<{ id: string }>('select id::text as id from app.stale_company_ids_for_jobs($1::uuid, $2::date) as id', [
    workspaceId,
    today,
  ]);
  return rows.map((r) => r.id);
}
