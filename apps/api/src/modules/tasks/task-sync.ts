// ADR-010 "Задачи": a task has exactly one cause, a legal deadline or a finding; one open task per cause; a task whose
// cause is gone is closed ("причината изчезна"), never deleted; a cause that comes back gets a new task. Pure: the plan
// of a refresh, written by tasks.service.

import type { TaskClosedReason } from '@invoicely/db/tasks';

// The reason of a task closed because its cause is gone: the deadline no longer applies, or the finding was closed,
// resolved or dismissed (one of TASK_CLOSED_REASONS of the table).
export const CLOSED_REASON_CAUSE_GONE: TaskClosedReason = 'cause_gone';

export interface OpenCauseTask {
  readonly id: string;
  // The id of the deadline or of the finding.
  readonly causeId: string;
}

export interface TaskPlan {
  // The causes without an open task: a task each.
  readonly create: string[];
  // The open tasks whose cause is gone.
  readonly close: string[];
}

export function planTasks(open: readonly OpenCauseTask[], causes: readonly string[]): TaskPlan {
  const live = new Set(causes);
  const covered = new Set(open.map((t) => t.causeId));
  return {
    create: causes.filter((c, i) => !covered.has(c) && causes.indexOf(c) === i),
    close: open.filter((t) => !live.has(t.causeId)).map((t) => t.id),
  };
}
