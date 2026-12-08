import {
  getCompanyState,
  getGetCompanyStateQueryKey,
  getListDeadlinesQueryKey,
  getListTasksQueryKey,
  listDeadlines,
  listTasks,
  useGetCompanyState,
  useListDeadlines,
  useListTasks,
} from './generated';
import { prefetch } from './query-client';
import type {
  GetCompanyState200,
  ListDeadlines200,
  ListDeadlines200ItemsItem,
  ListDeadlines200RemindersItem,
  ListTasks200,
  ListTasks200ItemsItem,
} from './generated/model';

// The deadlines, the tasks and the state of a company (INV-86; ADR-002 §9 "Задачи и срокове"; ADR-010): the routes of
// module tasks through the generated client (ADR-001 §4).
export type Deadline = ListDeadlines200ItemsItem;
export type Reminder = ListDeadlines200RemindersItem;
export type DeadlineList = ListDeadlines200;
export type Task = ListTasks200ItemsItem;
export type TaskList = ListTasks200;
export type CompanyState = GetCompanyState200;
export type DeadlineRuleCode = Deadline['ruleCode'];
export type ReminderRuleCode = Reminder['ruleCode'];
export type Urgency = NonNullable<Deadline['urgency']>;

// ADR-001 §4: the keys start with ["company", companyId]; a refresh reads all three again.
export const taskKeys = {
  deadlines: (companyId: string) => getListDeadlinesQueryKey(companyId),
  tasks: (companyId: string) => getListTasksQueryKey(companyId),
  state: (companyId: string) => getGetCompanyStateQueryKey(companyId),
};

// The background jobs refresh the company after a change and every night (ADR-002 §6), so the state is asked again
// every 10 s: a new „Последна проверка“ shows without a reload (К6, К10). TanStack Query does not ask while the tab is
// hidden.
const STATE_REFRESH_MS = 10_000;

// A failed load is shown at once with "Опитай пак" (ADR-001 §13); the user repeats it, not the cache.
export function useDeadlines(companyId: string) {
  return useListDeadlines(companyId, { query: { retry: false } });
}

export function useTasks(companyId: string) {
  return useListTasks(companyId, { query: { retry: false } });
}

export function useCompanyState(companyId: string) {
  return useGetCompanyState(companyId, { query: { retry: false, refetchInterval: STATE_REFRESH_MS } });
}

// Ahead of „Задачи“ and of „Срокове“ (a link pointed at): the same keys and requests as the hooks above.
export function prefetchTasks(companyId: string): void {
  prefetch(taskKeys.tasks(companyId), (signal) => listTasks(companyId, { signal }));
  prefetch(taskKeys.state(companyId), (signal) => getCompanyState(companyId, { signal }));
}

export function prefetchDeadlines(companyId: string): void {
  prefetch(taskKeys.deadlines(companyId), (signal) => listDeadlines(companyId, { signal }));
  prefetch(taskKeys.state(companyId), (signal) => getCompanyState(companyId, { signal }));
}
