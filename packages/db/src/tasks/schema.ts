// The tables of module tasks (ADR-011): deadlines, tasks and company_states (ADR-003 §17; the rules are ADR-010 "Задачи"
// and "Приоритет по законовия срок"; INV-86). RLS, the grants, the foreign keys to the tables of other modules and the
// audit triggers are in the SQL migrations, so this schema does not import the tables of another module.
import { DASHBOARD_STATES, FINDING_SEVERITIES, NEXT_ACTION_KINDS } from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { check, date, index, integer, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { app, oneOf } from '../app-schema.js';

// The life of a legal deadline of a company: open; submitted (INV-89 writes it); dropped when it no longer applies (the
// VAT registration or "Има служители" changed), kept so that its task keeps its cause. A dropped one that applies again
// is open again (the same row: one per company, rule and month).
export const DEADLINE_STATUSES = ['open', 'submitted', 'dropped'] as const;
export type DeadlineStatus = (typeof DEADLINE_STATUSES)[number];

export const TASK_KINDS = ['deadline', 'finding'] as const;
export const TASK_PRIORITIES = ['high', 'medium', 'low'] as const;
export const TASK_STATUSES = ['open', 'closed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

// Why a task was closed (ADR-010 "Задачи"): its cause is gone (the deadline no longer applies, the finding was closed,
// resolved or dismissed: "причината изчезна"), or the deadline was submitted (INV-89).
export const TASK_CLOSED_REASONS = ['cause_gone', 'submitted'] as const;
export type TaskClosedReason = (typeof TASK_CLOSED_REASONS)[number];

// "Срок": a legal deadline of a company for a month, made by tasks.refresh from deadline_rules (ADR-003 §17).
// deadline_rule_id is the version of the rule it used (ADR-006 §3).
export const deadlines = app.table(
  'deadlines',
  {
    id: uuid('id').primaryKey(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    companyId: uuid('company_id').notNull(),
    ruleCode: text('rule_code').notNull(),
    deadlineRuleId: uuid('deadline_rule_id').notNull(),
    // 'YYYY-MM': the month of the obligation.
    period: text('period').notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    status: text('status', { enum: DEADLINE_STATUSES }).notNull().default('open'),
  },
  (t) => [
    unique('deadlines_company_id_rule_code_period_key').on(t.companyId, t.ruleCode, t.period),
    index('deadlines_company_id_due_date_idx').on(t.companyId, t.dueDate),
    check('deadlines_status_check', oneOf(t.status, DEADLINE_STATUSES)),
    check('deadlines_period_check', sql`${sql.identifier(t.period.name)} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  ],
);

// "Задача" (Речник; ADR-010): work of the accountant for a company with exactly one cause, a deadline or a finding. It
// is never deleted; it is closed when its cause is gone. `title` is the text of the finding of a finding task (the
// screen builds the title of a deadline task from its rule and month). One open task per cause.
export const tasks = app.table(
  'tasks',
  {
    id: uuid('id').primaryKey(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    version: integer('version').notNull().default(1),
    companyId: uuid('company_id').notNull(),
    kind: text('kind', { enum: TASK_KINDS }).notNull(),
    period: text('period'),
    title: text('title'),
    dueDate: date('due_date', { mode: 'string' }),
    priority: text('priority', { enum: TASK_PRIORITIES }).notNull(),
    severity: text('severity', { enum: FINDING_SEVERITIES }),
    checkCode: text('check_code'),
    status: text('status', { enum: TASK_STATUSES }).notNull().default('open'),
    findingId: uuid('finding_id'),
    deadlineId: uuid('deadline_id'),
    closedReason: text('closed_reason', { enum: TASK_CLOSED_REASONS }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('tasks_deadline_id_open_key').on(t.deadlineId).where(sql`status = 'open'`),
    uniqueIndex('tasks_finding_id_open_key').on(t.findingId).where(sql`status = 'open'`),
    index('tasks_company_id_status_idx').on(t.companyId, t.status),
    check('tasks_kind_check', oneOf(t.kind, TASK_KINDS)),
    check('tasks_priority_check', oneOf(t.priority, TASK_PRIORITIES)),
    check('tasks_status_check', oneOf(t.status, TASK_STATUSES)),
    check('tasks_severity_check', oneOf(t.severity, FINDING_SEVERITIES)),
    check('tasks_closed_reason_check', oneOf(t.closedReason, TASK_CLOSED_REASONS)),
    check('tasks_period_check', sql`${sql.identifier(t.period.name)} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    // ADR-010: exactly one cause, of its kind.
    check(
      'tasks_one_cause_check',
      sql`(${sql.identifier(t.kind.name)} = 'deadline' and ${sql.identifier(t.deadlineId.name)} is not null and ${sql.identifier(t.findingId.name)} is null) or (${sql.identifier(t.kind.name)} = 'finding' and ${sql.identifier(t.findingId.name)} is not null and ${sql.identifier(t.deadlineId.name)} is null)`,
    ),
    // A closed task has its reason and its time.
    check(
      'tasks_closed_check',
      sql`(${sql.identifier(t.status.name)} = 'open') = (${sql.identifier(t.closedReason.name)} is null and ${sql.identifier(t.closedAt.name)} is null)`,
    ),
  ],
);

// The state of a company for the dashboard, one row per company (ADR-003 §17): refreshed_at, the "Последна проверка" of
// the screens (INV-86), and what tasks.refresh and the end of every handover of findings count (INV-88; ADR-001 §8): the
// state (red, yellow, green), the one next action (a rule of a legal deadline with its period, `findings` or
// `documents_review`), the nearest legal deadline without a submission and the counts of the open blocking, critical
// and warning findings and of the documents to review (0 until M3). The dashboard only reads them.
export const companyStates = app.table(
  'company_states',
  {
    companyId: uuid('company_id').primaryKey(),
    refreshedAt: timestamp('refreshed_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    state: text('state', { enum: DASHBOARD_STATES }).notNull().default('green'),
    nextActionKind: text('next_action_kind', { enum: NEXT_ACTION_KINDS }),
    nextActionPeriod: text('next_action_period'),
    nextDueDate: date('next_due_date', { mode: 'string' }),
    blockingFindings: integer('blocking_findings').notNull().default(0),
    criticalFindings: integer('critical_findings').notNull().default(0),
    warningFindings: integer('warning_findings').notNull().default(0),
    documentsToReview: integer('documents_to_review').notNull().default(0),
  },
  (t) => [
    check('company_states_state_check', oneOf(t.state, DASHBOARD_STATES)),
    check('company_states_next_action_kind_check', oneOf(t.nextActionKind, NEXT_ACTION_KINDS)),
    check('company_states_next_action_period_check', sql`${sql.identifier(t.nextActionPeriod.name)} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check(
      'company_states_counts_check',
      sql`${sql.identifier(t.blockingFindings.name)} >= 0 and ${sql.identifier(t.criticalFindings.name)} >= 0 and ${sql.identifier(t.warningFindings.name)} >= 0 and ${sql.identifier(t.documentsToReview.name)} >= 0`,
    ),
  ],
);
