import type { DeadlineRuleCode, ReminderRuleCode } from '@invoicely/shared';
import { ListDeadlines200ItemsItemRuleCode, ListDeadlines200RemindersItemRuleCode } from '../../services/generated/model';
import type { NextAction, UpcomingDeadline } from '../../services/companies';
import { daysText, deadlineTitle, reminderTitle } from '../tasks/task-labels';
import { weekdayName, weekdayShort } from '../../components/calendar-names';
import { dateParts, formatDayMonth, weekdayMondayFirst } from '../../helpers/date';
import { t } from '../../i18n/t';

// The words of „Табло“ (INV-88): pure, from the kinds and the numbers of the server (ADR-001 §8). The days to a deadline
// come from the server (ADR-001 §6); here they only become words, as on „Срокове“ (fragments/tasks).

// The codes of the contract, from the generated client: the values of @invoicely/shared would bring zod into the file
// of the dashboard (ADR-001 §15).
const DEADLINE_RULE_CODES: readonly string[] = Object.values(ListDeadlines200ItemsItemRuleCode);
const REMINDER_RULE_CODES: readonly string[] = Object.values(ListDeadlines200RemindersItemRuleCode);

function isDeadline(code: string): code is DeadlineRuleCode {
  return DEADLINE_RULE_CODES.includes(code);
}

function isReminder(code: string): code is ReminderRuleCode {
  return REMINDER_RULE_CODES.includes(code);
}

// The work behind the next action: „1 блокираща находка“, „2 критични находки“, „1 предупреждение“, „3 документа за
// преглед“.
function work(a: NextAction): string[] {
  return [
    a.blockingFindings > 0 ? t('dashboard.blocking', { n: a.blockingFindings }) : null,
    a.criticalFindings > 0 ? t('dashboard.critical', { n: a.criticalFindings }) : null,
    a.documentsToReview > 0 ? t('dashboard.documents', { n: a.documentsToReview }) : null,
    a.warningFindings > 0 ? t('dashboard.warnings', { n: a.warningFindings }) : null,
  ].filter((part) => part !== null);
}

// К2–К6: „ДДС за 09.2026, изтекъл преди 47 дни“; „ДДС за 11.2026, срок след 14 дни, 1 блокираща находка“;
// „1 предупреждение“. Nothing for a company without work.
export function nextActionText(a: NextAction | null): string {
  if (a === null) return '';
  if (isDeadline(a.kind) && a.period !== null && a.daysLeft !== null) {
    return [deadlineTitle(a.kind, a.period), daysText(a.daysLeft), ...work(a)].join(t('dashboard.separator'));
  }
  return work(a).join(t('dashboard.separator'));
}

// The title of a deadline or a reminder: „ДДС за 11.2026“, „ГДД за 2026“, „Приложение 9 към НОИ“.
export function upcomingTitle(d: Pick<UpcomingDeadline, 'ruleCode' | 'period' | 'dueDate'>): string {
  if (isDeadline(d.ruleCode)) return deadlineTitle(d.ruleCode, d.period);
  if (isReminder(d.ruleCode)) return reminderTitle({ ruleCode: d.ruleCode, period: d.period, dueDate: d.dueDate });
  return d.ruleCode;
}

// The label of a day of „Следващите 7 дни“ (К19): „днес · пн 30.11“, „утре · вт 01.12“, „ср 02.12“.
export function dayLabel(date: string, daysLeft: number): string {
  const parts = dateParts(date);
  const weekday = parts === null ? '' : weekdayShort(weekdayMondayFirst(parts));
  const relative = daysLeft === 0 ? t('dashboard.todayLabel') : daysLeft === 1 ? t('dashboard.tomorrowLabel') : null;
  const dayMonth = formatDayMonth(date);
  return relative === null ? t('dashboard.dayLabel', { weekday, dayMonth }) : t('dashboard.dayLabelRelative', { relative, weekday, dayMonth });
}

// К20: „14.11 е събота“, „25.10 е неделя“ (the name of the day of the rule), „25.12 е почивен ден“; nothing for a
// deadline on the day of its rule.
export function movedText(d: Pick<UpcomingDeadline, 'movedFrom' | 'movedBecause'>): string | null {
  if (d.movedFrom === null || d.movedBecause === null) return null;
  const parts = dateParts(d.movedFrom);
  const what = d.movedBecause === 'holiday' || parts === null ? t('dashboard.holiday') : weekdayName(weekdayMondayFirst(parts));
  return t('dashboard.moved', { dayMonth: formatDayMonth(d.movedFrom), what });
}
