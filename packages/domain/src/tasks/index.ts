// tasks (domain; ADR-010 "Задачи", "Приоритет по законовия срок"): the priority of a task, which findings make a task,
// and the order of the list of tasks. Pure: no database and no network.
import type { FindingSeverity } from '@invoicely/shared';

export type TaskKind = 'deadline' | 'finding';
export type TaskPriority = 'high' | 'medium' | 'low';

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

const PRIORITY_ORDER: readonly TaskPriority[] = ['high', 'medium', 'low'];
const SEVERITY_ORDER: readonly FindingSeverity[] = ['blocking', 'critical', 'warning', 'info'];

// What the order needs of a task. `rank` keeps two deadlines of one day in the order of the rules (ДДС before обр. 1 и
// обр. 6).
export interface OrderedTask {
  readonly dueDate: string | null;
  readonly priority: TaskPriority;
  readonly severity: FindingSeverity | null;
  readonly rank: number;
}

// "Ред: по срок, най-ранният първо, задачите без срок накрая; после по приоритет; после по тежест" (ADR-010).
export function compareTasks(a: OrderedTask, b: OrderedTask): number {
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  const byPriority = PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority);
  if (byPriority !== 0) return byPriority;
  const bySeverity = (a.severity === null ? 0 : SEVERITY_ORDER.indexOf(a.severity)) - (b.severity === null ? 0 : SEVERITY_ORDER.indexOf(b.severity));
  if (bySeverity !== 0) return bySeverity;
  return a.rank - b.rank;
}
