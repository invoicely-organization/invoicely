import {
  type DashboardState,
  type DeadlineRuleCode,
  type DeadlineShiftReason,
  type NextActionKind,
  UPCOMING_RULE_CODES,
  type UpcomingRuleCode,
} from '@invoicely/shared';
import { companyReminders, daysUntil, deadlineMove, ruleVersionFor } from '@invoicely/domain/calendar';
import type { WorkspaceReadTx } from '../../common/db/index.js';
import { companiesQueries } from '../companies/index.js';
import { periodsQueries } from '../periods/index.js';

// The read-only queries of module tasks for other modules (ADR-011): ready objects, not rows of its tables. Only the
// dashboard reads them (INV-88; ADR-002 §5 "той чете само готовите обобщения на tasks"), across the companies of a
// workspace in its read-only transaction; RLS shows only the companies with an access of the user (migration 0024).

// The state of a company as tasks counted it (company_states, ADR-003 §17; INV-88).
export interface CompanyStateView {
  readonly state: DashboardState;
  readonly nextActionKind: NextActionKind | null;
  readonly nextActionPeriod: string | null;
  readonly nextDueDate: string | null;
  readonly blockingFindings: number;
  readonly criticalFindings: number;
  readonly warningFindings: number;
  readonly documentsToReview: number;
}

// The state of each company of `companyIds` that has one; a company refreshed never yet has none.
export async function companyStates(tx: WorkspaceReadTx, companyIds: readonly string[]): Promise<ReadonlyMap<string, CompanyStateView>> {
  const rows = await tx.query<CompanyStateView & { readonly companyId: string }>(
    `select company_id::text as "companyId", state, next_action_kind as "nextActionKind",
            next_action_period as "nextActionPeriod", next_due_date::text as "nextDueDate",
            blocking_findings as "blockingFindings", critical_findings as "criticalFindings",
            warning_findings as "warningFindings", documents_to_review as "documentsToReview"
       from app.company_states where company_id = any($1::uuid[])`,
    [companyIds],
  );
  return new Map(rows.map(({ companyId, ...state }) => [companyId, state]));
}

// One deadline of one day for all the companies that have it (INV-88 К17), with why it is not on the day of its rule
// (К20). A reminder (К9) is never moved.
export interface UpcomingGroup {
  readonly ruleCode: UpcomingRuleCode;
  readonly reminder: boolean;
  readonly period: string;
  readonly dueDate: string;
  readonly movedFrom: string | null;
  readonly movedBecause: DeadlineShiftReason | null;
  readonly companyIds: readonly string[];
}

// The legal deadlines without a submission and the dated reminders of the companies of `companyIds` (of the workspace)
// from `today` to `days` days after it, one group per rule, period and day; by day, then in the order of the rules.
export async function upcoming(
  tx: WorkspaceReadTx,
  workspaceId: string,
  companyIds: readonly string[],
  today: string,
  days: number,
): Promise<UpcomingGroup[]> {
  const deadlines = await tx.query<{ ruleCode: DeadlineRuleCode; period: string; dueDate: string; companyIds: string[] }>(
    `select rule_code as "ruleCode", period, due_date::text as "dueDate", array_agg(company_id::text) as "companyIds"
       from app.deadlines
      where company_id = any($1::uuid[]) and status = 'open' and due_date between $2::date and $2::date + $3::int
      group by rule_code, period, due_date`,
    [companyIds, today, days],
  );
  const rules = await periodsQueries.deadlineRules(tx);
  const holidays = await periodsQueries.holidays(tx);
  const groups = new Map<string, { ruleCode: UpcomingRuleCode; reminder: boolean; period: string; dueDate: string; companyIds: string[] }>();
  for (const d of deadlines) groups.set(`${d.ruleCode} ${d.period} ${d.dueDate}`, { ...d, reminder: false });

  const wanted = new Set(companyIds);
  for (const company of await companiesQueries.deadlineFactsInWorkspace(tx, workspaceId)) {
    if (!wanted.has(company.id)) continue;
    for (const r of companyReminders({ company, rules, holidays, today })) {
      if (r.period === null || r.dueDate === null) continue;
      const left = daysUntil(today, r.dueDate);
      if (left < 0 || left > days) continue;
      const key = `${r.ruleCode} ${r.period} ${r.dueDate}`;
      const group = groups.get(key);
      if (group === undefined) groups.set(key, { ruleCode: r.ruleCode, reminder: true, period: r.period, dueDate: r.dueDate, companyIds: [company.id] });
      else group.companyIds.push(company.id);
    }
  }

  return [...groups.values()]
    .map((g) => {
      const rule = ruleVersionFor(rules, g.ruleCode, g.period);
      const move = rule === null ? null : deadlineMove(rule, g.period, holidays);
      return { ...g, movedFrom: move?.from ?? null, movedBecause: move?.reason ?? null };
    })
    .sort((a, b) => {
      if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
      const byRule = UPCOMING_RULE_CODES.indexOf(a.ruleCode) - UPCOMING_RULE_CODES.indexOf(b.ruleCode);
      return byRule !== 0 ? byRule : a.period.localeCompare(b.period);
    });
}
