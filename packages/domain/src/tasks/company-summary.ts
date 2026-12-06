// The state of a company for the dashboard, its one next action, and the order of „Днес“ and of the list (INV-88;
// ADR-001 §8; ADR-010 "Приоритет по законовия срок"). Pure: the open deadlines, the counts of the open findings and the
// documents to review and today come in as arguments; module tasks writes the result into company_states.
import {
  DEADLINE_RULE_CODES,
  type DashboardState,
  type DeadlineRuleCode,
  type NextActionKind,
} from '@invoicely/shared';
import { daysBetween } from '../calendar/calendar.ts';
import { deadlineUrgency } from '../calendar/company-deadlines.ts';

// The thresholds of the colours (ADR-001 "Отворено" т. 1: parameters of the server, so the web does not change with
// them). Red is the rule of „Срокове“ (`deadlineUrgency`, ADR-010 "Приоритет по законовия срок": passed or in up to 3
// days), so the dashboard and „Срокове“ colour a deadline the same; yellow is in 4 to 7 days.
const YELLOW_WITHIN_DAYS = 7;

// A legal deadline of the company without a submission (status open of `deadlines`).
export interface OpenDeadline {
  readonly ruleCode: DeadlineRuleCode;
  readonly period: string;
  readonly dueDate: string;
}

// The open findings of the company that make a task (ADR-010 "Задачи" т. 2), by severity.
export interface FindingCounts {
  readonly blocking: number;
  readonly critical: number;
  readonly warning: number;
}

export interface SummaryInput {
  // Today in Bulgaria, 'YYYY-MM-DD'.
  readonly today: string;
  readonly deadlines: readonly OpenDeadline[];
  readonly findings: FindingCounts;
  // M3; 0 in M1.
  readonly documentsToReview: number;
}

export interface SummaryAction {
  readonly kind: NextActionKind;
  readonly period: string | null;
  readonly dueDate: string | null;
}

export interface CompanySummary {
  readonly state: DashboardState;
  readonly nextAction: SummaryAction | null;
  // The nearest legal deadline without a submission: the first key of the order of „Днес“.
  readonly nextDueDate: string | null;
  readonly blockingFindings: number;
  readonly criticalFindings: number;
  readonly warningFindings: number;
  readonly documentsToReview: number;
}

// The earliest deadline; on one day the order of the rules (ДДС before обр. 1 и обр. 6).
function nearest(deadlines: readonly OpenDeadline[]): OpenDeadline | null {
  let best: OpenDeadline | null = null;
  for (const d of deadlines) {
    if (
      best === null ||
      d.dueDate < best.dueDate ||
      (d.dueDate === best.dueDate && DEADLINE_RULE_CODES.indexOf(d.ruleCode) < DEADLINE_RULE_CODES.indexOf(best.ruleCode))
    ) {
      best = d;
    }
  }
  return best;
}

// ADR-001 §8: "червено: законов срок е изтекъл или е до 3 дни и няма подаване; или има отворена блокираща или критична
// находка; жълто: има работа: документи за преглед, предупреждения, ...; или срок след 4 до 7 дни без подаване; зелено:
// нищо от горното". A reminder is never here (it is no task, ADR-010 "Задачи" т. 1).
// The next action, in the order of ADR-001 §8: the nearest legal deadline without a submission; then the blocking and
// critical findings; then the documents to review. A company yellow for its warnings only gets them as its next action,
// so that every company with work says what the work is (INV-88 "Защо": "със следващото си действие").
export function companySummary({ today, deadlines, findings, documentsToReview }: SummaryInput): CompanySummary {
  const next = nearest(deadlines);
  const daysLeft = next === null ? null : daysBetween(today, next.dueDate);
  const serious = findings.blocking + findings.critical;
  let state: DashboardState = 'green';
  if ((daysLeft !== null && deadlineUrgency(daysLeft) !== null) || serious > 0) state = 'red';
  else if ((daysLeft !== null && daysLeft <= YELLOW_WITHIN_DAYS) || findings.warning > 0 || documentsToReview > 0) state = 'yellow';

  let nextAction: SummaryAction | null = null;
  if (next !== null) nextAction = { kind: next.ruleCode, period: next.period, dueDate: next.dueDate };
  else if (serious > 0) nextAction = { kind: 'findings', period: null, dueDate: null };
  else if (documentsToReview > 0) nextAction = { kind: 'documents_review', period: null, dueDate: null };
  else if (findings.warning > 0) nextAction = { kind: 'findings', period: null, dueDate: null };

  return {
    state,
    nextAction,
    nextDueDate: next?.dueDate ?? null,
    blockingFindings: findings.blocking,
    criticalFindings: findings.critical,
    warningFindings: findings.warning,
    documentsToReview,
  };
}

// What the order of the dashboard needs of a company.
export interface DashboardOrderItem {
  readonly name: string;
  readonly state: DashboardState;
  readonly nextDueDate: string | null;
  readonly blockingFindings: number;
  readonly criticalFindings: number;
  readonly documentsToReview: number;
}

const collator = new Intl.Collator('bg', { sensitivity: 'base' });

// Two names of firms in the order of the Bulgarian alphabet, whatever the case („Фирма А ЕООД“ before „фирма б ООД“).
export function compareNames(a: string, b: string): number {
  return collator.compare(a, b);
}

// ADR-001 §8, "Днес": "(1) най-близкия законов срок без подаване, изтеклите първи; (2) броя блокиращи и критични
// находки, повече първо; (3) броя документи за преглед, повече първо; (4) името". The list "Всички фирми": "същият
// приоритет, зелените по име": the red and yellow ones in that order, then the green ones by name.
export function compareDashboardCompanies(a: DashboardOrderItem, b: DashboardOrderItem): number {
  const aGreen = a.state === 'green';
  const bGreen = b.state === 'green';
  if (aGreen !== bGreen) return aGreen ? 1 : -1;
  if (!aGreen) {
    if (a.nextDueDate !== b.nextDueDate) {
      if (a.nextDueDate === null) return 1;
      if (b.nextDueDate === null) return -1;
      return a.nextDueDate < b.nextDueDate ? -1 : 1;
    }
    const serious = b.blockingFindings + b.criticalFindings - (a.blockingFindings + a.criticalFindings);
    if (serious !== 0) return serious;
    if (a.documentsToReview !== b.documentsToReview) return b.documentsToReview - a.documentsToReview;
  }
  return compareNames(a.name, b.name);
}
