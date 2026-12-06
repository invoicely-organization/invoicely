// tasks (domain; ADR-010 "Задачи", "Приоритет по законовия срок"; ADR-001 §8): the priority of a task, which findings
// make a task, the order of the list of tasks, and the state of a company for the dashboard (INV-88). Pure: no database
// and no network.
import { FINDING_SEVERITIES, type FindingSeverity, TASK_PRIORITIES, type TaskKind, type TaskPriority } from '@invoicely/shared';

export type { TaskKind, TaskPriority };

// "висок: задача със законов срок (НАП, НОИ); среден: задача без законов срок с блокираща или критична находка; нисък:
// другите задачи без законов срок" (ADR-010).
export function taskPriority(task: { readonly kind: TaskKind; readonly severity: FindingSeverity | null }): TaskPriority {
  if (task.kind === 'deadline') return 'high';
  return task.severity === 'blocking' || task.severity === 'critical' ? 'medium' : 'low';
}

// "по една задача за всяка отворена находка с тежест блокираща, критична или предупреждение ... Информацията не прави
// задача" (ADR-010 "Задачи" т. 2).
export function findingMakesTask(severity: FindingSeverity): boolean {
  return severity !== 'info';
}

// What the order needs of a task. `rank` keeps two deadlines of one day in the order of the rules (ДДС before обр. 1 и
// обр. 6).
export interface OrderedTask {
  readonly dueDate: string | null;
  readonly priority: TaskPriority;
  readonly severity: FindingSeverity | null;
  readonly rank: number;
}

// "Ред: по срок, най-ранният първо, задачите без срок накрая; после по приоритет; после по тежест" (ADR-010). The
// priorities and the severities in the order of the contract (TASK_PRIORITIES, FINDING_SEVERITIES).
export function compareTasks(a: OrderedTask, b: OrderedTask): number {
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  const byPriority = TASK_PRIORITIES.indexOf(a.priority) - TASK_PRIORITIES.indexOf(b.priority);
  if (byPriority !== 0) return byPriority;
  const bySeverity = (a.severity === null ? 0 : FINDING_SEVERITIES.indexOf(a.severity)) - (b.severity === null ? 0 : FINDING_SEVERITIES.indexOf(b.severity));
  if (bySeverity !== 0) return bySeverity;
  return a.rank - b.rank;
}

// INV-88: the state of a company for the dashboard, its next action and the order of „Днес“ and of the list.
export * from './company-summary.ts';
