import { z } from 'zod';
import { COMPANY_ACCESS_ROLES } from '../enums.ts';
import { listOf, localDateSchema, momentSchema, periodSchema, uuidSchema, workspaceParamsSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';
import { DEADLINE_RULE_CODES, REMINDER_RULE_CODES } from './tasks.ts';

// The dashboard "Всички фирми" (INV-88; ADR-001 §8; ADR-002 §5 "Четене през фирми: само таблото", §9; ADR-003 §17;
// ADR-010 "Приоритет по законовия срок"). The server counts, orders and dates everything; the browser only shows it. It
// gives kinds and numbers, not text: the words are in apps/web screens/dashboard/texts.ts.

// The state of a company, one per company (ADR-001 §8): `red` "спешно" (a legal deadline passed or in up to 3 days
// without a submission, or an open blocking or critical finding), `yellow` "има работа" (an open warning, documents to
// review, or a legal deadline in 4 to 7 days), `green` "наред" (nothing of that). In the order of the tiles.
export const DASHBOARD_STATES = ['red', 'yellow', 'green'] as const;
export type DashboardState = (typeof DASHBOARD_STATES)[number];

// The filter of the list: one state (a tile), or `red_yellow`, the red and the yellow ones ("Виж всички (N)" of „Днес“).
export const DASHBOARD_FILTERS = [...DASHBOARD_STATES, 'red_yellow'] as const;
export type DashboardFilter = (typeof DASHBOARD_FILTERS)[number];

// What the next action of a company is about (ADR-001 §8, in this order): the nearest legal deadline without a
// submission (its rule: `vat_return`, `nra_forms_1_6`); else the open blocking and critical findings, then the
// warnings (`findings`); else the documents to review (`documents_review`, from M3; 0 in M1).
export const NEXT_ACTION_KINDS = [...DEADLINE_RULE_CODES, 'findings', 'documents_review'] as const;
export type NextActionKind = (typeof NEXT_ACTION_KINDS)[number];

// Why a legal deadline is on another day than the one of its rule (ДОПК чл. 22, ал. 7): the day of the rule is a
// Saturday, a Sunday or an official non-working day (КТ чл. 154).
export const DEADLINE_SHIFT_REASONS = ['saturday', 'sunday', 'holiday'] as const;
export type DeadlineShiftReason = (typeof DEADLINE_SHIFT_REASONS)[number];

// The rules of the rows of „Следващите 7 дни“: the legal deadlines and the reminders (INV-86).
export const UPCOMING_RULE_CODES = [...DEADLINE_RULE_CODES, ...REMINDER_RULE_CODES] as const;
export type UpcomingRuleCode = (typeof UPCOMING_RULE_CODES)[number];

// The next action of a company, with the work behind it (ADR-001 §8: "Текстът събира срока и работата зад него"). A
// deadline has its period, its due date and the days to it (counted by the server from today in Bulgaria, ADR-001 §6:
// -47 is "изтекъл преди 47 дни"); `findings` and `documents_review` have none of them. The counts are of the open
// findings and of the documents to review of the company.
export const nextActionSchema = z.object({
  kind: z.enum(NEXT_ACTION_KINDS),
  period: periodSchema.nullable(),
  dueDate: localDateSchema.nullable(),
  daysLeft: z.int().nullable(),
  blockingFindings: z.int().min(0),
  criticalFindings: z.int().min(0),
  warningFindings: z.int().min(0),
  documentsToReview: z.int().min(0),
});
export type NextAction = z.infer<typeof nextActionSchema>;

// A company of the dashboard: a row of „Днес“ and of „Всички фирми“ (ADR-001 §8: "`companies.items` има същата форма
// като `today`"). `role` is the access of the user to it (`accountant`, `company_owner`). A company without a next
// action has nothing to do.
export const dashboardCompanySchema = z.object({
  companyId: uuidSchema,
  companyName: z.string(),
  eik: z.string(),
  role: z.enum(COMPANY_ACCESS_ROLES),
  state: z.enum(DASHBOARD_STATES),
  nextAction: nextActionSchema.nullable(),
});
export type DashboardCompany = z.infer<typeof dashboardCompanySchema>;

// One row of „Следващите 7 дни“ or „По-късно“: one deadline of one day for all the companies that have it, not a row per
// company (К17). `reminder` is a deadline that is only a reminder (К9: ГДД, never red). `daysLeft` is 0 today, 1
// tomorrow. `movedFrom` and `movedBecause`: the day of the rule and why the deadline is not on it, else both null
// (К20). `companies` are the first three by name (id and name), `companyCount` all of them.
export const upcomingDeadlineSchema = z.object({
  ruleCode: z.enum(UPCOMING_RULE_CODES),
  reminder: z.boolean(),
  period: periodSchema,
  dueDate: localDateSchema,
  daysLeft: z.int().min(0),
  movedFrom: localDateSchema.nullable(),
  movedBecause: z.enum(DEADLINE_SHIFT_REASONS).nullable(),
  companyCount: z.int().min(1),
  companies: z.array(z.object({ companyId: uuidSchema, companyName: z.string() })).max(3),
});
export type UpcomingDeadline = z.infer<typeof upcomingDeadlineSchema>;

// The filters of the list "Всички фирми": a part of the name in any case or of the ЕИК (`q`), the state, the page.
// The cursor is the one `companies.nextCursor` gave.
export const dashboardQuerySchema = z.object({
  q: z.string().max(200).optional(),
  state: z.enum(DASHBOARD_FILTERS).optional(),
  cursor: z.string().regex(/^\d+$/).optional(),
});
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;

// The dashboard of the companies of the workspace the user has an access to (ADR-001 §8), top to bottom:
// - `counts`: the three tiles and the number of all the companies (`total`), whatever the filters of the list;
// - `today`: „Днес“, up to 10 red and yellow companies in the order of ADR-001 §8 (the nearest legal deadline without a
//   submission, the passed ones first; more blocking and critical findings first; more documents to review first; the
//   name); "Виж всички (N)" is counts.red + counts.yellow;
// - `week`: „Следващите 7 дни“, the deadlines and reminders of today and the 6 days after it, by date;
// - `later`: „По-късно“, the ones after the seventh day, up to 30 days ahead;
// - `companies`: "Всички фирми" by the filters, a page of 100: the red and yellow ones in the order of „Днес“, then the
//   green ones by name.
// `today`, `week` and `later` are of the first page only: a next page (a `cursor`) has them empty. `asOf` is when the
// server answered.
export const dashboardSchema = z.object({
  asOf: momentSchema,
  counts: z.object({ red: z.int().min(0), yellow: z.int().min(0), green: z.int().min(0), total: z.int().min(0) }),
  today: z.array(dashboardCompanySchema).max(10),
  week: z.array(upcomingDeadlineSchema),
  later: z.array(upcomingDeadlineSchema),
  companies: listOf(dashboardCompanySchema),
});
export type Dashboard = z.infer<typeof dashboardSchema>;

// The only read across the companies (ADR-002 §5). Not a member of the workspace: 403.
export const getDashboard = {
  name: 'getDashboard',
  method: 'GET',
  path: '/workspaces/{workspaceId}/dashboard',
  module: 'dashboard',
  access: 'read',
  idempotencyKey: false,
  params: workspaceParamsSchema,
  query: dashboardQuerySchema,
  response: dashboardSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;
