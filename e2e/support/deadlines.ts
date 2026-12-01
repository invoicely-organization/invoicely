// INV-86 "Сроковете и задачите на всяка фирма": helpers of the tests of the task and of the scenarios S-11, S-12 and
// S-06 step 5. Texts exactly as in the task (К1–К25) and in the doc "Регресионни сценарии (E2E)".
//
// Contract these tests assume (ADR-002 §8, §9; ADR-003 §17, §19; ADR-010; the registry of packages/shared, tasks.ts):
// - GET /api/v1/companies/{companyId}/deadlines -> 200 { items: [{ id, ruleCode ('vat_return' | 'nra_forms_1_6'),
//   period 'YYYY-MM', dueDate 'YYYY-MM-DD', daysLeft, urgency ('overdue' | 'due_soon' | null) }], nextCursor,
//   reminders: [{ ruleCode, period, dueDate }] }.
// - GET /api/v1/companies/{companyId}/tasks -> 200 { items: [{ id, kind ('deadline' | 'finding'), priority, period,
//   dueDate, daysLeft, urgency, ruleCode, checkCode, message, severity }], nextCursor }.
// - GET /api/v1/companies/{companyId}/state -> 200 { refreshedAt, refreshJobId }.
// - POST /api/v1/companies/{companyId}/refresh with Idempotency-Key -> 202 { jobId }; GET /companies/{companyId}/jobs/
//   {jobId} -> { jobId, status, progress, result, error }.
// - The company has `hasEmployees` (POST, GET, PATCH /companies; on by default) and the column vat_deregistered_at.
// - Tables (ADR-003 §17, §19): app.deadlines (company_id, rule_code, deadline_rule_id, period, due_date, status),
//   app.tasks (company_id, kind, period, due_date, priority, status 'open' | 'closed', finding_id, deadline_id,
//   closed_reason), app.company_states (company_id, refreshed_at), app.operations (id = jobId, company_id, kind, status).
// - The queue tasks.refresh with the key "{companyId}:company"; the test-stack route POST /api/v1/test/jobs/tasks.nightly
//   sends tasks.nightly ("тестът я вика направо", К15) and answers 202; it is 404 outside the test stack.
import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { type Answer, call, field } from './companies';
import { inTx, query } from './db';
import { apiUrl } from './env';

export const D = {
  tasks: 'Задачи',
  deadlines: 'Срокове',
  dashboard: 'Табло',
  reminders: 'Напомняния',
  reminder: 'напомняне', // К7, К22
  overdue: 'изтекъл', // К22
  soon: 'до 3 дни', // К22
  check: 'Провери сега', // К11
  lastCheck: 'Последна проверка: ', // К11
  checked: 'Проверката мина', // К25
  hasEmployees: 'Има служители', // К6
  open: 'Отвори', // К17
  allGood: 'Всичко е наред', // К18
  toDashboard: 'Към таблото', // К18
  noAccess: 'Нямаш достъп до тази фирма', // К14
  finding: 'находка', // К23
  vat: (mmYyyy: string) => `ДДС за ${mmYyyy}`, // К1
  forms: (mmYyyy: string) => `обр. 1 и обр. 6 за ${mmYyyy}`, // К1
  gdd: (year: string) => `ГДД за ${year}`, // К7
  gfo: (year: string) => `ГФО за ${year}`, // К7
  advance: 'Авансова вноска по ЗКПО', // К7 "авансовите вноски по ЗКПО"
  appendix9: 'Приложение 9', // К7
  due: (ddmmyyyy: string) => `до ${ddmmyyyy}`, // К22
  overdueBy: (n: number) => `изтекъл преди ${n} ${n === 1 ? 'ден' : 'дни'}`, // К3
  inDays: (n: number) => `срок след ${n} дни`, // К3
} as const;

export const deadlinesPath = (companyId: string) => `/c/${companyId}/deadlines`;
export const tasksPath = (companyId: string) => `/c/${companyId}/tasks`;

export interface DeadlineItem {
  id: string;
  ruleCode: string;
  period: string;
  dueDate: string;
  daysLeft: number;
  urgency: string | null;
}
export interface ReminderItem {
  ruleCode: string;
  period: string | null;
  dueDate: string | null;
}
export interface TaskItem {
  id: string;
  kind: 'deadline' | 'finding';
  priority: string;
  period: string | null;
  dueDate: string | null;
  daysLeft: number | null;
  urgency: string | null;
  ruleCode: string | null;
  checkCode: string | null;
  message: string | null;
  severity: string | null;
}

export async function getDeadlines(token: string, companyId: string): Promise<Answer> {
  return call(token, 'GET', `/companies/${companyId}/deadlines`);
}
export async function getTasks(token: string, companyId: string): Promise<Answer> {
  return call(token, 'GET', `/companies/${companyId}/tasks`);
}
export async function getState(token: string, companyId: string): Promise<Answer> {
  return call(token, 'GET', `/companies/${companyId}/state`);
}
export async function postRefresh(token: string, companyId: string, key: string = randomUUID()): Promise<Answer> {
  return call(token, 'POST', `/companies/${companyId}/refresh`, undefined, { 'Idempotency-Key': key });
}
export async function getJob(token: string, companyId: string, jobId: string): Promise<Answer> {
  return call(token, 'GET', `/companies/${companyId}/jobs/${jobId}`);
}

export async function deadlineItems(token: string, companyId: string): Promise<DeadlineItem[]> {
  const r = await getDeadlines(token, companyId);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return field<DeadlineItem[]>(r, 'items') ?? [];
}
export async function reminderItems(token: string, companyId: string): Promise<ReminderItem[]> {
  const r = await getDeadlines(token, companyId);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return field<ReminderItem[]>(r, 'reminders') ?? [];
}
export async function taskItems(token: string, companyId: string): Promise<TaskItem[]> {
  const r = await getTasks(token, companyId);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return field<TaskItem[]>(r, 'items') ?? [];
}

// "ruleCode period dueDate", the short form of a deadline in the expectations.
export function short(d: Pick<DeadlineItem, 'ruleCode' | 'period' | 'dueDate'>): string {
  return `${d.ruleCode} ${d.period} ${d.dueDate}`;
}

// Waits until the deadlines of the company answer `check` (the refresh runs in the background).
export async function waitDeadlines(
  token: string,
  companyId: string,
  check: (items: DeadlineItem[]) => boolean,
  timeout = 60_000,
): Promise<DeadlineItem[]> {
  let last: DeadlineItem[] = [];
  await expect
    .poll(
      async () => {
        last = await deadlineItems(token, companyId);
        return check(last);
      },
      { timeout, intervals: [250, 500, 1_000] },
    )
    .toBe(true);
  return last;
}

export async function waitTasks(
  token: string,
  companyId: string,
  check: (items: TaskItem[]) => boolean,
  timeout = 60_000,
): Promise<TaskItem[]> {
  let last: TaskItem[] = [];
  await expect
    .poll(
      async () => {
        last = await taskItems(token, companyId);
        return check(last);
      },
      { timeout, intervals: [250, 500, 1_000] },
    )
    .toBe(true);
  return last;
}

// The database (the stack's superuser, outside RLS) -------------------------------------------------------------

export interface DeadlineRow {
  rule_code: string;
  period: string;
  due_date: string;
  status: string;
  deadline_rule_id: string;
  rule_of_id: string | null;
}
export async function deadlineRows(companyId: string): Promise<DeadlineRow[]> {
  return query<DeadlineRow>(
    `select d.rule_code, d.period, d.due_date::text as due_date, d.status, d.deadline_rule_id::text as deadline_rule_id,
            r.code as rule_of_id
       from app.deadlines d left join app.deadline_rules r on r.id = d.deadline_rule_id
      where d.company_id = $1 order by d.due_date, d.rule_code`,
    [companyId],
  );
}

export interface TaskRow {
  id: string;
  kind: string;
  status: string;
  closed_reason: string | null;
  finding_id: string | null;
  deadline_id: string | null;
}
export async function taskRows(companyId: string): Promise<TaskRow[]> {
  return query<TaskRow>(
    `select id::text, kind, status, closed_reason, finding_id::text, deadline_id::text
       from app.tasks where company_id = $1 order by created_at, id`,
    [companyId],
  );
}

export async function refreshJobCount(companyId: string, since = '-infinity'): Promise<number> {
  const rows = await query<{ n: number }>(
    `select count(*)::int as n from pgboss.job where name = 'tasks.refresh' and singleton_key = $1 and created_on >= $2::timestamptz`,
    [`${companyId}:company`, since],
  );
  return rows[0]?.n ?? 0;
}

// The transaction that inserted a row of `table`: the xmin of its audit row (an audit row is written by the trigger in
// the transaction of the change and never updated, while the row itself may be updated later). Two rows inserted by one
// transaction have the same (К10 "в същата транзакция").
export async function insertTxOf(table: string, rowId: string): Promise<string[]> {
  const rows = await query<{ x: string }>(
    "select xmin::text as x from app.audit_log where table_name = $1 and row_id = $2 and action = 'insert'",
    [table, rowId],
  );
  return rows.map((r) => r.x);
}

// К15: "тестът я вика направо" — tasks.nightly through the route of the test stack.
export async function runNightly(): Promise<void> {
  const res = await fetch(`${apiUrl()}/api/v1/test/jobs/tasks.nightly`, { method: 'POST' });
  expect(res.status, await res.text()).toBe(202);
}

// Runs `look` while the row of company_states of the company is held in a transaction of the test, so a refresh that
// runs waits on it (К12: "докато предишната проверка върви"); the row is let go afterwards, also when `look` fails, so
// the refresh of the stack never stays waiting.
export async function whileRefreshHeld(companyId: string, look: () => Promise<void>): Promise<void> {
  const held = await holdRefresh(companyId);
  try {
    await look();
  } finally {
    await held.release();
  }
}

// Holds the row of company_states of the company in a transaction of the test. `release` ends the transaction and lets
// the refresh finish. Use whileRefreshHeld, which always lets it go.
async function holdRefresh(companyId: string): Promise<{ release: () => Promise<void> }> {
  let release: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    release = resolve;
  });
  let locked: () => void = () => undefined;
  const isLocked = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const tx = inTx(async (c) => {
    await c.query('select 1 from app.company_states where company_id = $1 for update', [companyId]);
    locked();
    await done;
  });
  await isLocked;
  return {
    release: async () => {
      release();
      await tx;
    },
  };
}

// tasks.nightly refreshes every company of the stack and runs its checks; the test that calls it waits until those jobs
// are done, so the scenario after it (S-11, in the same serial run) does not wait behind them.
export async function waitJobsDone(timeout = 120_000): Promise<void> {
  await expect
    .poll(
      async () =>
        (
          await query<{ n: number }>(
            "select count(*)::int as n from pgboss.job where name in ('tasks.refresh', 'checks.run') and state in ('created', 'retry', 'active')",
          )
        )[0]?.n ?? 0,
      { timeout, intervals: [500, 1_000, 2_000] },
    )
    .toBe(0);
}

// "Последна проверка: 30.11.2026, 14:05" as the instant it names, Sofia time.
export function lastCheckAt(text: string): Date | null {
  const m = /Последна проверка: (\d{2})\.(\d{2})\.(\d{4}), (\d{2}):(\d{2})/.exec(text);
  if (m === null) return null;
  const [, dd, mm, yyyy, hh, mi] = m;
  const local = `${yyyy}-${mm}-${dd}T${hh}:${mi}:00`;
  for (const offsetH of [2, 3]) {
    const d = new Date(new Date(`${local}Z`).getTime() - offsetH * 3_600_000);
    const shown = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .format(d)
      .replace(' ', 'T');
    if (shown === local) return d;
  }
  return null;
}

// The time of the api: the clock of the test stack where it exists (locally, and when e2e/framework/staging.spec.ts runs
// this scenario against the local stack); on staging that route is 404 and the api keeps the real time.

// The instant of „Последна проверка“ on the screen (ms), 0 when there is none.
export async function lastCheckTime(page: Page): Promise<number> {
  const text = await page.getByText(D.lastCheck).first().textContent();
  return lastCheckAt(text ?? '')?.getTime() ?? 0;
}
