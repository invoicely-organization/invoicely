// entities/task: the deadlines, the reminders, the tasks and the state of a company (INV-86; ADR-010 "Задачи"): the
// queries of GET /deadlines, /tasks and /state, their keys, the words of a deadline and a task, and the grey row.
export { taskKeys, useCompanyState, useDeadlines, useTasks } from './task-queries';
export type { CompanyState, Deadline, DeadlineList, Reminder, Task, TaskList, Urgency } from './task-queries';
export { deadlineLine, deadlineTitle, monthLabel, reminderLine, reminderTitle, taskLine, taskSentence, taskTitle } from './task-labels';
export { GroupLabel, ReminderBadge, TaskLinkRow, TaskRow, UrgencyBadge } from './task-row';
export { taskTexts } from './texts';
