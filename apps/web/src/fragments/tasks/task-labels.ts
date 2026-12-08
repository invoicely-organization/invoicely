import { formatDate, formatPeriod } from '../../helpers/date';
import type { Deadline, DeadlineRuleCode, Reminder, Task } from '../../services/tasks';
import { monthTitle } from '../../components/calendar-names';
import { t } from '../../i18n/t';

const QUARTERS = ['task.quarters.0', 'task.quarters.1', 'task.quarters.2', 'task.quarters.3'] as const;

// The words of a deadline, a reminder and a task (INV-86 К1–К3, К7, К17, К22, К23). Pure: the days come from the
// server (ADR-001 §6), the dates are text and formatted by helpers/date.

// „ДДС за 09.2026“.
export function deadlineTitle(ruleCode: DeadlineRuleCode, period: string): string {
  return t(`task.deadlineTitles.${ruleCode}`, { period: formatPeriod(period) });
}

// „изтекъл преди 47 дни“, „днес“, „утре“, „срок след 14 дни“.
export function daysText(daysLeft: number): string {
  if (daysLeft < 0) return t('task.overdueDays', { n: -daysLeft });
  if (daysLeft === 0) return t('task.today');
  if (daysLeft === 1) return t('task.tomorrow');
  return t('task.daysAhead', { n: daysLeft });
}

// „до 14.10.2026 · изтекъл преди 47 дни“.
export function deadlineLine(deadline: Pick<Deadline, 'dueDate' | 'daysLeft'>): string {
  return t('task.dueWithDays', { date: formatDate(deadline.dueDate), days: daysText(deadline.daysLeft) });
}

// „ГДД за 2026“, „Авансова вноска по ЗКПО за I тримесечие на 2027“, „Приложение 9 към НОИ“.
export function reminderTitle(reminder: Reminder): string {
  const year = reminder.period?.slice(0, 4) ?? '';
  const quarterKey = QUARTERS[Number(reminder.period?.slice(5, 7) ?? '3') / 3 - 1];
  const quarter = quarterKey === undefined ? '' : t(quarterKey);
  return t(`task.reminderTitles.${reminder.ruleCode}`, { year, quarter });
}

// „до 30.06.2027“; Приложение 9 has no date of its own.
export function reminderLine(reminder: Reminder): string {
  return reminder.dueDate === null ? t('task.appendix9Due') : t('task.due', { date: formatDate(reminder.dueDate) });
}

// „Октомври 2026“ for '2026-10': the month of a due date, the label of its group (К22).
export function monthLabel(month: string): string {
  return monthTitle(Number(month.slice(0, 4)), Number(month.slice(5, 7)), true);
}

// The title and the muted line of a task: a deadline as on „Срокове“; a finding by its own text, with „находка“.
export function taskTitle(task: Task): string {
  if (task.ruleCode !== null && task.period !== null) return deadlineTitle(task.ruleCode, task.period);
  return task.message ?? '';
}

export function taskLine(task: Task): string {
  if (task.dueDate !== null && task.daysLeft !== null) return deadlineLine({ dueDate: task.dueDate, daysLeft: task.daysLeft });
  return t('task.finding');
}

// The next step of „Задачи“ (К17): „ДДС за 09.2026, изтекъл преди 47 дни“, or the text of the finding.
export function taskSentence(task: Task): string {
  return task.daysLeft === null ? taskTitle(task) : t('task.sentence', { title: taskTitle(task), days: daysText(task.daysLeft) });
}
