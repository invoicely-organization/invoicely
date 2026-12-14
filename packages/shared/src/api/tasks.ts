import { z } from 'zod';
import { FINDING_SEVERITIES } from '../enums.ts';
import { companyParamsSchema, jobAcceptedSchema, listOf, localDateSchema, momentSchema, periodSchema, uuidSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The deadlines, the tasks and the state of a company (INV-86; ADR-010 "Задачи", "Приоритет по законовия срок", "Една
// точка пуска проверките"; ADR-002 §9 "Задачи и срокове"; ADR-003 §17). The routes are in module tasks: the time of the
// last check is company_states.refreshed_at, and companies (L0) does not read tasks.

// The legal deadlines that are tasks (ADR-010 "Задачи" т. 1), by the codes of deadline_rules (INV-81): ДДС, and обр. 1 и
// обр. 6 while the company has employees.
export const DEADLINE_RULE_CODES = ['vat_return', 'nra_forms_1_6'] as const;
export type DeadlineRuleCode = (typeof DEADLINE_RULE_CODES)[number];

// The deadlines that are only a reminder (INV-86 "Кои срокове важат за фирмата"; Етапите на v1, M1): never a task, never
// red. ГДД, ГФО, the advance payments by ЗКПО, and Приложение 9 for a company with employees (its date depends on the
// sick leave, M9).
export const REMINDER_RULE_CODES = ['cit_annual_return', 'annual_financial_statements', 'cit_quarterly_advance', 'nssi_appendix_9'] as const;
export type ReminderRuleCode = (typeof REMINDER_RULE_CODES)[number];

// The state of a company in company_states, counted by tasks: `red` "спешно", `yellow` "има работа", `green` "наред".
export const COMPANY_STATES = ['red', 'yellow', 'green'] as const;
export type CompanyStateColor = (typeof COMPANY_STATES)[number];

// What the next action of a company in company_states is about: its nearest legal deadline, its open findings or its
// documents to review.
export const NEXT_ACTION_KINDS = [...DEADLINE_RULE_CODES, 'findings', 'documents_review'] as const;
export type NextActionKind = (typeof NEXT_ACTION_KINDS)[number];

// Why a legal deadline is on another day than the one of its rule (ДОПК чл. 22, ал. 7): the day of the rule is a
// Saturday, a Sunday or an official non-working day (КТ чл. 154).
export const DEADLINE_SHIFT_REASONS = ['saturday', 'sunday', 'holiday'] as const;
export type DeadlineShiftReason = (typeof DEADLINE_SHIFT_REASONS)[number];

// A deadline that is passed (`overdue`), or today or in up to 3 days (`due_soon`): the task is red (ADR-010 "Приоритет по
// законовия срок"). A deadline further ahead has none.
export const DEADLINE_URGENCIES = ['overdue', 'due_soon'] as const;
export type DeadlineUrgency = (typeof DEADLINE_URGENCIES)[number];

// The one cause of a task (ADR-010 "Задачи"): a legal deadline or a finding.
export const TASK_KINDS = ['deadline', 'finding'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

// ADR-010 "Приоритет по законовия срок": high with a legal deadline; medium for a blocking or critical finding; low else.
export const TASK_PRIORITIES = ['high', 'medium', 'low'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

// One legal deadline of the company: the rule, the month it is for, the due date (moved off a non-working day by the
// rule) and the days to it, counted by the server from today in Bulgaria (ADR-001 §6): -14 is "изтекъл преди 14 дни".
export const deadlineItemSchema = z.object({
  id: uuidSchema,
  ruleCode: z.enum(DEADLINE_RULE_CODES),
  period: periodSchema,
  dueDate: localDateSchema,
  daysLeft: z.int(),
  urgency: z.enum(DEADLINE_URGENCIES).nullable(),
});
export type DeadlineItem = z.infer<typeof deadlineItemSchema>;

// One reminder: the next one of its rule. `period` is the month of the obligation ('2026-12' is the year 2026 of ГДД and
// ГФО, '2027-03' the first quarter of 2027); both are null for Приложение 9, whose date depends on the sick leave.
export const reminderItemSchema = z.object({
  ruleCode: z.enum(REMINDER_RULE_CODES),
  period: periodSchema.nullable(),
  dueDate: localDateSchema.nullable(),
});
export type ReminderItem = z.infer<typeof reminderItemSchema>;

// „Срокове“: the legal deadlines from the month of the start date to 3 months ahead of today, by due date, and the
// reminders. One page.
export const deadlineListSchema = listOf(deadlineItemSchema).extend({ reminders: z.array(reminderItemSchema) });
export type DeadlineList = z.infer<typeof deadlineListSchema>;

// One open task. A deadline task has the rule, the period, the due date and the days to it; a finding task has the
// code, the text and the severity of its finding (its due date is empty in M1: a check of the company has no period).
export const taskItemSchema = z.object({
  id: uuidSchema,
  kind: z.enum(TASK_KINDS),
  priority: z.enum(TASK_PRIORITIES),
  period: periodSchema.nullable(),
  dueDate: localDateSchema.nullable(),
  daysLeft: z.int().nullable(),
  urgency: z.enum(DEADLINE_URGENCIES).nullable(),
  ruleCode: z.enum(DEADLINE_RULE_CODES).nullable(),
  checkCode: z.string().nullable(),
  message: z.string().nullable(),
  severity: z.enum(FINDING_SEVERITIES).nullable(),
});
export type TaskItem = z.infer<typeof taskItemSchema>;

// „Задачи“: the open tasks in the order of ADR-010: by due date, the earliest first, the ones without a due date last;
// then by priority; then by severity. One page.
export const taskListSchema = listOf(taskItemSchema);
export type TaskList = z.infer<typeof taskListSchema>;

// The state of the company: when its deadlines and tasks were last refreshed (null before the first refresh), and the
// refresh that is queued or running now (its jobId, for GET /companies/{companyId}/jobs/{jobId}), else null.
export const companyStateSchema = z.object({
  refreshedAt: momentSchema.nullable(),
  refreshJobId: uuidSchema.nullable(),
});
export type CompanyState = z.infer<typeof companyStateSchema>;

export const listDeadlines = {
  name: 'listDeadlines',
  method: 'GET',
  path: '/companies/{companyId}/deadlines',
  module: 'tasks',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  response: deadlineListSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

export const listTasks = {
  name: 'listTasks',
  method: 'GET',
  path: '/companies/{companyId}/tasks',
  module: 'tasks',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  response: taskListSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

export const getCompanyState = {
  name: 'getCompanyState',
  method: 'GET',
  path: '/companies/{companyId}/state',
  module: 'tasks',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  response: companyStateSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// „Провери сега“: the checks of the open periods and the refresh of the deadlines and tasks, 202 with the jobId of the
// refresh. While a refresh of the company is queued or running, its jobId comes back and no new one starts.
export const refreshCompany = {
  name: 'refreshCompany',
  method: 'POST',
  path: '/companies/{companyId}/refresh',
  module: 'tasks',
  access: 'write',
  idempotencyKey: true,
  params: companyParamsSchema,
  response: jobAcceptedSchema,
  status: 202,
  errors: ['VALIDATION_FAILED', 'IDEMPOTENCY_KEY_REQUIRED', 'IDEMPOTENCY_KEY_REUSED', 'FORBIDDEN'],
} as const satisfies ApiRoute;
