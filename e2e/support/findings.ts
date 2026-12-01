// INV-84 "Фоновите задачи в api и първата проверка": helpers for e2e/scenarios/inv84-proverki.spec.ts and S-08.
// Texts exactly as in the task (К1–К13, "Какво правим").
//
// Contract these tests assume (ADR-002 §8, §9; ADR-003 §17, §19; ADR-010). Say so in the PR if it differs; the test
// author decides.
// - GET  /api/v1/companies/{companyId}/findings -> 200 { items: [...] }; 403 without access to the company (К13).
// - POST /api/v1/companies/{companyId}/findings/{id}/dismiss with Idempotency-Key and { reason, version } -> 200;
//   an empty reason -> 400 VALIDATION_FAILED; 403 without access (К13).
// - app.findings (ADR-003 §17): id, company_id, check_code, fingerprint, severity, source, status, version, ...;
//   the reason of a dismissal is a column of the finding, so the one audit row of the dismissal (the update of the
//   row) carries who, when and the reason (К12).
// - pg-boss in the schema pgboss (ADR-003 §19): pgboss.job (id, name, singleton_key, state, created_on, started_on,
//   completed_on, data); checks.run of a company check has singleton_key "{companyId}:company" (Agent notes).
// - The api of the stack runs with the background jobs on (JOBS_ENABLED=true; tools/e2e/stack.mjs) and writes its log
//   to E2E_API_LOG (tools/e2e/run.mjs), pino JSON, one line per entry (ADR-013).
// - The card of the company (/c/{companyId}) shows the open warning with "Предупреждение" next to the text and a
//   button "Наред е"; it refreshes itself, so a new or changed finding shows "до минута" without a reload.
//   "Наред е" opens a dialog (role dialog) "Защо е наред?" with a text field for the reason and a button "Наред е".
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { expect, type Page } from '@playwright/test';
import { query } from './db';
import { call, type Answer } from './companies';

export const F = {
  warning: 'Предупреждение', // "До текста винаги стои тежестта: „Предупреждение“"
  missing: (fields: string) => `Липсват данни за фактура: ${fields}`, // "Текстът на картата"
  onlyVat: 'Липсва ДДС номер', // К2
  ok: 'Наред е', // К5
  why: 'Защо е наред?', // К5
  enterReason: 'Въведи причина', // К5
  reason: 'Клиентът сменя адреса, данните идват след месец', // К5
  jobFailed: 'Автоматичната проверка на фирмата не мина', // К11
  noAccess: 'Нямаш достъп до тази фирма', // К13
} as const;

export const CODE = 'company.missing-invoice-data';

export interface FindingRow {
  id: string;
  checkCode: string;
  fingerprint: string;
  severity: string;
  source: string;
  status: string;
  version: number;
}

export async function findingsOf(companyId: string, checkCode = CODE): Promise<FindingRow[]> {
  return query<FindingRow>(
    `select id::text as id, check_code as "checkCode", fingerprint, severity, source, status, version
       from app.findings where company_id = $1 and check_code = $2 order by created_at, id`,
    [companyId, checkCode],
  );
}

export async function openFinding(companyId: string, checkCode = CODE): Promise<FindingRow | undefined> {
  return (await findingsOf(companyId, checkCode)).find((f) => f.status === 'open');
}

// Waits until the company has an open finding of `checkCode` and returns it.
export async function waitOpen(companyId: string, checkCode = CODE, timeout = 90_000): Promise<FindingRow> {
  await expect.poll(async () => (await openFinding(companyId, checkCode))?.id, { timeout, intervals: [1000] }).toBeTruthy();
  const f = await openFinding(companyId, checkCode);
  if (!f) throw new Error('the open finding is gone');
  return f;
}

export interface JobRow {
  id: string;
  state: string;
  createdOn: string;
  startedOn: string | null;
  completedOn: string | null;
}

export async function checksJobs(companyId: string, since?: string): Promise<JobRow[]> {
  return query<JobRow>(
    `select id::text as id, state, to_json(created_on)#>>'{}' as "createdOn", to_json(started_on)#>>'{}' as "startedOn",
            to_json(completed_on)#>>'{}' as "completedOn"
       from pgboss.job where name = 'checks.run' and singleton_key = $1 and ($2::timestamptz is null or created_on >= $2::timestamptz)
      order by created_on`,
    [`${companyId}:company`, since ?? null],
  );
}

export async function dbNow(): Promise<string> {
  return (await query<{ now: string }>("select to_json(now())#>>'{}' as now"))[0]?.now ?? '';
}

// Waits until checks.run of the company created after `since` has completed (the check ran after a change).
export async function waitChecksRan(companyId: string, since: string, timeout = 90_000): Promise<void> {
  await expect
    .poll(async () => (await checksJobs(companyId, since)).some((j) => j.state === 'completed'), { timeout, intervals: [1000] })
    .toBe(true);
}

export async function listFindings(token: string, companyId: string): Promise<Answer> {
  return call(token, 'GET', `/companies/${companyId}/findings`);
}

export async function dismiss(token: string, companyId: string, findingId: string, body: { reason: string; version: number }): Promise<Answer> {
  return call(token, 'POST', `/companies/${companyId}/findings/${findingId}/dismiss`, body, { 'Idempotency-Key': randomUUID() });
}

// The lines of the api log of the stack (E2E_API_LOG).
export function apiLogLines(): string[] {
  const path = process.env.E2E_API_LOG ?? '';
  if (path === '') throw new Error('E2E_API_LOG is not set: the stack (tools/e2e/run.mjs) gives the path of the api log');
  return readFileSync(path, 'utf8').split('\n').filter((l) => l.trim() !== '');
}

// The warning of the check on the card: "Предупреждение" next to the exact text.
export async function expectWarning(page: Page, text: string, timeout = 70_000): Promise<void> {
  await expect(page.getByText(text, { exact: true })).toBeVisible({ timeout });
  await expect(page.getByText(F.warning, { exact: true }).first()).toBeVisible();
}

export async function expectNoWarning(page: Page, timeout = 70_000): Promise<void> {
  await expect(page.getByText(/^Липсват данни за фактура: |^Липсва ДДС номер$/)).toHaveCount(0, { timeout });
}

export function okDialog(page: Page) {
  const dialog = page.getByRole('dialog').filter({ hasText: F.why });
  return {
    dialog,
    reason: dialog.getByRole('textbox').first(),
    confirm: dialog.getByRole('button', { name: F.ok, exact: true }),
  };
}

export async function openOkDialog(page: Page): Promise<ReturnType<typeof okDialog>> {
  await page.getByRole('button', { name: F.ok, exact: true }).first().click();
  const d = okDialog(page);
  await expect(d.dialog).toBeVisible(); // К5: "диалогът пита „Защо е наред?“"
  return d;
}
