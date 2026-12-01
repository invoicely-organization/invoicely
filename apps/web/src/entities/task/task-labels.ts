import { formatDate, formatPeriod } from '../../shared/date';
import type { Deadline, DeadlineRuleCode, Reminder, Task } from './task-queries';
import { taskTexts as t } from './texts';
import { monthTitle } from '../../shared/components';

// The words of a deadline, a reminder and a task (INV-86 К1–К3, К7, К17, К22, К23). Pure: the days come from the
// server (ADR-001 §6), the dates are text and formatted by shared/date.

// „ДДС за 09.2026“.
export function deadlineTitle(ruleCode: DeadlineRuleCode, period: string): string {
  return t.deadlineTitles[ruleCode](formatPeriod(period));
}

// „изтекъл преди 47 дни“, „днес“, „утре“, „срок след 14 дни“.
export function daysText(daysLeft: number): string {
  if (daysLeft < 0) return t.overdueDays(-daysLeft);
  if (daysLeft === 0) return t.today;
  if (daysLeft === 1) return t.tomorrow;
  return t.daysAhead(daysLeft);
}

// „до 14.10.2026 · изтекъл преди 47 дни“.
export function deadlineLine(deadline: Pick<Deadline, 'dueDate' | 'daysLeft'>): string {
  return t.dueWithDays(formatDate(deadline.dueDate), daysText(deadline.daysLeft));
}

// „ГДД за 2026“, „Авансова вноска по ЗКПО за I тримесечие на 2027“, „Приложение 9 към НОИ“.
export function reminderTitle(reminder: Reminder): string {
  const year = reminder.period?.slice(0, 4) ?? '';
  const quarter = t.quarters[Number(reminder.period?.slice(5, 7) ?? '3') / 3 - 1] ?? '';
  return t.reminderTitles[reminder.ruleCode](year, quarter);
}

// „до 30.06.2027“; Приложение 9 has no date of its own.
export function reminderLine(reminder: Reminder): string {
  return reminder.dueDate === null ? t.appendix9Due : t.due(formatDate(reminder.dueDate));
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
  return t.finding;
}

// The next step of „Задачи“ (К17): „ДДС за 09.2026, изтекъл преди 47 дни“, or the text of the finding.
export function taskSentence(task: Task): string {
  return task.daysLeft === null ? taskTitle(task) : t.sentence(taskTitle(task), daysText(task.daysLeft));
}
