import { DEADLINE_RULE_CODES, type DeadlineRuleCode, REMINDER_RULE_CODES, type ReminderRuleCode } from '@invoicely/shared';
import type { NextAction, UpcomingDeadline } from '../../entities/company';
import { daysText, deadlineTitle, reminderTitle } from '../../entities/task';
import { weekdayName, weekdayShort } from '../../shared/components';
import { dateParts, formatDayMonth, weekdayMondayFirst } from '../../shared/date';
import { dashboardTexts as t } from './texts';

// The words of „Табло“ (INV-88): pure, from the kinds and the numbers of the server (ADR-001 §8). The days to a deadline
// come from the server (ADR-001 §6); here they only become words, as on „Срокове“ (entities/task).

function isDeadline(code: string): code is DeadlineRuleCode {
  return (DEADLINE_RULE_CODES as readonly string[]).includes(code);
}

function isReminder(code: string): code is ReminderRuleCode {
  return (REMINDER_RULE_CODES as readonly string[]).includes(code);
}

// The work behind the next action: „1 блокираща находка“, „2 критични находки“, „1 предупреждение“, „3 документа за
// преглед“.
function work(a: NextAction): string[] {
  return [
    a.blockingFindings > 0 ? t.blocking(a.blockingFindings) : null,
    a.criticalFindings > 0 ? t.critical(a.criticalFindings) : null,
    a.documentsToReview > 0 ? t.documents(a.documentsToReview) : null,
    a.warningFindings > 0 ? t.warnings(a.warningFindings) : null,
  ].filter((part) => part !== null);
}

// К2–К6: „ДДС за 09.2026, изтекъл преди 47 дни“; „ДДС за 11.2026, срок след 14 дни, 1 блокираща находка“;
// „1 предупреждение“. Nothing for a company without work.
export function nextActionText(a: NextAction | null): string {
  if (a === null) return '';
  if (isDeadline(a.kind) && a.period !== null && a.daysLeft !== null) {
    return t.join([`${deadlineTitle(a.kind, a.period)}`, daysText(a.daysLeft), ...work(a)]);
  }
  return t.join(work(a));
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
  const relative = daysLeft === 0 ? t.todayLabel : daysLeft === 1 ? t.tomorrowLabel : null;
  return t.dayLabel(relative, weekday, formatDayMonth(date));
}

// К20: „14.11 е събота“, „25.10 е неделя“ (the name of the day of the rule), „25.12 е почивен ден“; nothing for a
// deadline on the day of its rule.
export function movedText(d: Pick<UpcomingDeadline, 'movedFrom' | 'movedBecause'>): string | null {
  if (d.movedFrom === null || d.movedBecause === null) return null;
  const parts = dateParts(d.movedFrom);
  const what = d.movedBecause === 'holiday' || parts === null ? t.holiday : weekdayName(weekdayMondayFirst(parts));
  return t.moved(formatDayMonth(d.movedFrom), what);
}
