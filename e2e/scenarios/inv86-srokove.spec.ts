// INV-86 "Сроковете и задачите на всяка фирма": the criteria against the local stack (the api with the background jobs
// on, the database). "В тестовете днес е 30.11.2026, освен ако критерият казва друго": the stack's clock. The pure parts
// are in packages/domain (company-deadlines.test.ts, tasks.test.ts) and apps/api (task-sync, operations, queues); the
// screens (К11–К14, К17–К25) in apps/web/src/screens/company-tasks/company-tasks-screens.test.tsx; К16 is S-11, S-12
// and S-06 step 5. The contract these tests assume is at the top of e2e/support/deadlines.ts.
import { randomUUID } from 'node:crypto';
import { expect, test } from '../support/test';
import { isLocal } from '../support/env';
import { query } from '../support/db';
import { accessToken } from '../support/registration';
import type { Kantora } from '../support/kantora';
import { call, createCompany, type CompanyInput, EIK, FIRMA_A, FIRMA_B, FIRMA_V, field } from '../support/companies';
import { dismiss, waitOpen } from '../support/findings';
import { DEFAULT_NOW, sofia } from '../support/clock';
import {
  deadlineItems,
  deadlineRows,
  getDeadlines,
  getJob,
  getState,
  getTasks,
  holdRefresh,
  postRefresh,
  refreshJobCount,
  reminderItems,
  runNightly,
  short,
  taskItems,
  taskRows,
  waitDeadlines,
  waitTasks,
  xminOf,
} from '../support/deadlines';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };

// К1: Фирма А ЕООД: ДДС регистрация от 01.03.2024, "Има служители" (on by default), start 01.09.2026.
// The whole list on 30.11.2026 (К1–К4): by due date, moved off the non-working days (ДОПК чл. 22, ал. 7), up to 28.02.2027.
const FIRMA_A_DEADLINES = [
  'vat_return 2026-09 2026-10-14',
  'nra_forms_1_6 2026-09 2026-10-26',
  'vat_return 2026-10 2026-11-16',
  'nra_forms_1_6 2026-10 2026-11-25',
  'vat_return 2026-11 2026-12-14',
  'nra_forms_1_6 2026-11 2026-12-29',
  'vat_return 2026-12 2027-01-14',
  'nra_forms_1_6 2026-12 2027-01-25',
  'vat_return 2027-01 2027-02-15',
  'nra_forms_1_6 2027-01 2027-02-25',
];

async function setup(kantora: (o?: typeof MARIA) => Promise<Kantora>, input: CompanyInput = FIRMA_A) {
  const maria = await kantora(MARIA);
  const token = await accessToken(maria.email, maria.password);
  const id = await createCompany(token, maria.workspaceId, input);
  return { maria, token, id };
}

async function patch(token: string, id: string, changes: Record<string, unknown>): Promise<void> {
  const current = await call(token, 'GET', `/companies/${id}`);
  const r = await call(token, 'PATCH', `/companies/${id}`, { ...changes, version: field<number>(current, 'version') });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
}

const forms = (items: { ruleCode: string | null }[]) => items.filter((d) => d.ruleCode === 'nra_forms_1_6');

test('К1, К2, К3, К4, К10: a new company with ДДС, employees and start 01.09.2026 has its deadlines within a minute without a button, each with the version of its rule', async ({ kantora }) => {
  test.setTimeout(120_000);
  const { token, id } = await setup(kantora);
  // К10: "до минута, без да чакам нощта и без да натискам бутона".
  const items = await waitDeadlines(token, id, (d) => d.length > 0, 60_000);
  expect(items.map(short)).toEqual(FIRMA_A_DEADLINES); // К1, К2, К4
  const byKey = new Map(items.map((d) => [`${d.ruleCode} ${d.period}`, d]));
  expect(byKey.get('vat_return 2026-10')?.daysLeft).toBe(-14); // К3 „изтекъл преди 14 дни“
  expect(byKey.get('vat_return 2026-10')?.urgency).toBe('overdue');
  expect(byKey.get('vat_return 2026-09')?.daysLeft).toBe(-47); // К17 „изтекъл преди 47 дни“
  expect(byKey.get('vat_return 2026-11')?.daysLeft).toBe(14);
  expect(byKey.get('vat_return 2026-11')?.urgency).toBeNull();
  // К1: "Всеки ред в deadlines пази deadline_rule_id на версията на правилото."
  const rows = await deadlineRows(id);
  expect(rows).toHaveLength(FIRMA_A_DEADLINES.length);
  for (const r of rows) expect(r.rule_of_id, `${r.rule_code} ${r.period}`).toBe(r.rule_code);
  // К10: "Създаването пуска enqueueCompanyRefresh в същата транзакция": the company, its operation and its job were
  // written by one transaction (one xmin), so a refused save leaves no refresh in the queue.
  const companyTx = await xminOf('app.companies', 'id = $1', [id]);
  const opTx = await xminOf('app.operations', "company_id = $1 and kind = 'tasks.refresh' order by created_at limit 1", [id]);
  const jobTx = await xminOf('pgboss.job', "name = 'tasks.refresh' and singleton_key = $1 order by created_on limit 1", [`${id}:company`]);
  expect(opTx).toEqual(companyTx);
  expect(jobTx).toEqual(companyTx);
});

test('К5: no VAT registration gives no VAT deadline; "ДДС регистрация от" 01.11.2026 starts at 11.2026; a registration ended on 15.10.2026 ends at 10.2026', async ({ kantora }) => {
  test.setTimeout(150_000);
  const { maria, token, id: noVat } = await setup(kantora, FIRMA_B);
  const items = await waitDeadlines(token, noVat, (d) => d.length > 0);
  expect(items.filter((d) => d.ruleCode === 'vat_return')).toEqual([]); // К5

  const from1101 = await createCompany(token, maria.workspaceId, { ...FIRMA_V, vatRegisteredFrom: '2026-11-01', startDate: '2026-09-01' });
  const vat = (await waitDeadlines(token, from1101, (d) => d.length > 0)).filter((d) => d.ruleCode === 'vat_return');
  expect(vat[0] && short(vat[0])).toBe('vat_return 2026-11 2026-12-14'); // К5

  const ended = await createCompany(token, maria.workspaceId, { ...FIRMA_A, eik: EIK.firmaG, name: 'Фирма Г ЕООД', vatNumber: `BG${EIK.firmaG}` });
  await waitDeadlines(token, ended, (d) => d.length > 0);
  await query('update app.companies set vat_deregistered_at = $2 where id = $1', [ended, '2026-10-15']); // no field on a screen yet
  expect((await postRefresh(token, ended)).status).toBe(202);
  const last = await waitDeadlines(token, ended, (d) => d.filter((x) => x.ruleCode === 'vat_return').at(-1)?.period === '2026-10');
  expect(last.filter((d) => d.ruleCode === 'vat_return').map(short).at(-1)).toBe('vat_return 2026-10 2026-11-16'); // К5
});

test('К6: "Има служители" is on for a new company; off, saved: within a minute обр. 1 и обр. 6 leave the deadlines and the tasks; on again: they come back', async ({ kantora }) => {
  test.setTimeout(180_000);
  const { token, id } = await setup(kantora);
  expect(field<boolean>(await call(token, 'GET', `/companies/${id}`), 'hasEmployees')).toBe(true); // К6
  await waitTasks(token, id, (t) => forms(t).length > 0);

  await patch(token, id, { hasEmployees: false });
  await waitDeadlines(token, id, (d) => d.length > 0 && forms(d).length === 0, 60_000); // К6 "до минута ... изчезват"
  await waitTasks(token, id, (t) => forms(t).length === 0, 60_000);
  expect((await taskRows(id)).filter((t) => t.kind === 'deadline' && t.status === 'closed').length).toBeGreaterThan(0);

  await patch(token, id, { hasEmployees: true });
  const back = await waitDeadlines(token, id, (d) => forms(d).length === 5, 60_000); // К6 "когато го включа, се връщат"
  expect(back.map(short)).toEqual(FIRMA_A_DEADLINES);
  await waitTasks(token, id, (t) => forms(t).length === 5, 60_000);
});

test('К11, К12: „Провери сега“ refreshes within 10 seconds and moves the time; a second press while it runs gets the same jobId and starts nothing new', async ({ kantora }) => {
  test.setTimeout(150_000);
  const { token, id } = await setup(kantora);
  await waitDeadlines(token, id, (d) => d.length > 0);
  const before = field<string>(await getState(token, id), 'refreshedAt');
  expect(before).toBeTruthy();

  // К12: hold the state row of the company, so the refresh that runs waits on it.
  const held = await holdRefresh(id);
  const since = (await query<{ now: string }>('select now()::text as now'))[0]?.now ?? '-infinity';
  const first = await postRefresh(token, id);
  expect(first.status, JSON.stringify(first.body)).toBe(202);
  const jobId = field<string>(first, 'jobId');
  expect(jobId).toMatch(/^[0-9a-f-]{36}$/);
  const second = await postRefresh(token, id); // a new press: a new key
  expect(second.status).toBe(202);
  expect(field<string>(second, 'jobId')).toBe(jobId); // К12 "API връща същия jobId"
  expect(field<string>(await getState(token, id), 'refreshJobId')).toBe(jobId); // К12: the screen keeps the button off
  expect(await refreshJobCount(id, since)).toBe(1); // К12 "нова не тръгва"
  await held.release();

  // К11: "до 10 секунди ... часът се сменя".
  await expect.poll(async () => field<string>(await getJob(token, id, jobId ?? ''), 'status'), { timeout: 10_000 }).toBe('succeeded');
  const state = await getState(token, id);
  expect(field<string>(state, 'refreshedAt')).not.toBe(before);
  expect(field<string | null>(state, 'refreshJobId')).toBeNull();
  const job = await getJob(token, id, jobId ?? '');
  expect(field<{ refreshedAt: string }>(job, 'result')?.refreshedAt).toBe(field<string>(state, 'refreshedAt'));
});

test('К11: off "Има служители", saved, then „Провери сега": within 10 seconds обр. 1 и обр. 6 are gone and the time is new', async ({ kantora }) => {
  test.setTimeout(120_000);
  const { token, id } = await setup(kantora);
  await waitDeadlines(token, id, (d) => forms(d).length > 0);
  const before = field<string>(await getState(token, id), 'refreshedAt');
  await patch(token, id, { hasEmployees: false });
  const r = await postRefresh(token, id);
  expect(r.status).toBe(202);
  await waitDeadlines(token, id, (d) => forms(d).length === 0, 10_000); // К11 "до 10 секунди"
  expect(field<string>(await getState(token, id), 'refreshedAt')).not.toBe(before);
});

test('К7, К8: „Задачи“ has the deadlines by date, the earliest first, the finding task last, the red ones marked; the reminders are not tasks', async ({ kantora }) => {
  test.setTimeout(150_000);
  const { token, id } = await setup(kantora, { ...FIRMA_A, city: undefined, postalCode: undefined });
  await waitOpen(id);
  const tasks = await waitTasks(token, id, (t) => t.some((x) => x.kind === 'finding'), 60_000);
  expect(tasks.filter((t) => t.kind === 'deadline').map((t) => `${t.ruleCode} ${t.period} ${t.dueDate}`)).toEqual(FIRMA_A_DEADLINES); // К8
  const last = tasks.at(-1);
  expect([last?.kind, last?.dueDate, last?.message]).toEqual(['finding', null, 'Липсват данни за фактура: град, пощенски код']); // К8
  expect(tasks.filter((t) => t.kind === 'deadline').every((t) => t.priority === 'high')).toBe(true); // ADR-010
  expect(last?.priority).toBe('low'); // a warning without a legal deadline
  const vat09 = tasks.find((t) => t.ruleCode === 'vat_return' && t.period === '2026-09');
  expect([vat09?.urgency, vat09?.daysLeft]).toEqual(['overdue', -47]); // К8 "в червено, винаги с текста за срока"
  const reminders = await reminderItems(token, id);
  expect(reminders.map((r) => r.ruleCode).sort()).toEqual(['annual_financial_statements', 'cit_annual_return', 'cit_quarterly_advance', 'nssi_appendix_9']); // К7
  expect(tasks.some((t) => ['annual_financial_statements', 'cit_annual_return', 'cit_quarterly_advance', 'nssi_appendix_9'].includes(t.ruleCode ?? ''))).toBe(false); // К7
});

test('К9: filling the missing data closes the finding and its task with "причината изчезна"; a finding marked „Наред е“ closes its task too', async ({ kantora }) => {
  test.setTimeout(180_000);
  const noCity = { ...FIRMA_A, city: undefined, postalCode: undefined };
  const { maria, token, id } = await setup(kantora, noCity);
  await waitOpen(id);
  await waitTasks(token, id, (t) => t.some((x) => x.kind === 'finding'), 60_000);
  await patch(token, id, { city: 'София', postalCode: '1000' });
  await waitTasks(token, id, (t) => t.length > 0 && !t.some((x) => x.kind === 'finding'), 60_000); // К9 "излиза от „Задачи“"
  const closed = (await taskRows(id)).filter((t) => t.kind === 'finding');
  expect(closed.map((t) => [t.status, t.closed_reason])).toEqual([['closed', 'cause_gone']]); // К9 "причината изчезна"

  const other = await createCompany(token, maria.workspaceId, { ...noCity, eik: EIK.firmaG, name: 'Фирма Г ЕООД', vatNumber: `BG${EIK.firmaG}` });
  const f = await waitOpen(other);
  await waitTasks(token, other, (t) => t.some((x) => x.kind === 'finding'), 60_000);
  const r = await dismiss(token, other, f.id, { reason: 'Клиентът сменя адреса, данните идват след месец', version: f.version });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  await waitTasks(token, other, (t) => !t.some((x) => x.kind === 'finding'), 10_000); // К9 "„Наред е“ също затваря задачата си"
  expect((await taskRows(other)).filter((t) => t.kind === 'finding').map((t) => t.status)).toEqual(['closed']);
});

test('К14: a user of another workspace gets 403 for the deadlines, the tasks, the state and „Провери сега" of my company', async ({ kantora }) => {
  test.setTimeout(120_000);
  const { id } = await setup(kantora);
  const ivan = await kantora(IVAN);
  const other = await accessToken(ivan.email, ivan.password);
  expect((await getDeadlines(other, id)).status).toBe(403); // К14
  expect((await getTasks(other, id)).status).toBe(403);
  expect((await getState(other, id)).status).toBe(403);
  expect((await postRefresh(other, id)).status).toBe(403);
  expect(await refreshJobCount(id)).toBe(1); // only the one of the creation; the refused press sent none
});

test('К15: tasks.nightly sends one tasks.refresh per company and the checks of its open periods; a second refresh does not duplicate; on 01.12.2026 the refresh makes the month 01.2027', { tag: '@clock' }, async ({ kantora, clock }) => {
  test.setTimeout(180_000);
  await clock.set(new Date(DEFAULT_NOW));
  const { token, id } = await setup(kantora);
  await waitDeadlines(token, id, (d) => d.length > 0);
  const deadlinesBefore = await deadlineRows(id);
  const tasksBefore = await taskRows(id);
  expect((await query('select 1 from app.periods where company_id = $1 and period = $2', [id, '2027-01'])).length).toBe(0);

  await clock.set(sofia('2026-12-01T03:00')); // "Когато днес е 01.12.2026"
  const since = (await query<{ now: string }>('select now()::text as now'))[0]?.now ?? '-infinity';
  await runNightly(); // "тестът я вика направо"
  await expect.poll(() => refreshJobCount(id, since), { timeout: 30_000 }).toBe(1); // К15 "по една tasks.refresh на фирма"
  await expect
    .poll(async () => (await query('select 1 from pgboss.job where name = $1 and singleton_key like $2 and created_on >= $3::timestamptz', ['checks.run', `${id}:%`, since])).length, { timeout: 30_000 })
    .toBeGreaterThan(0); // К15 "и проверките за отворените ѝ периоди"
  await expect
    .poll(async () => (await query('select kind from app.periods where company_id = $1 and period = $2', [id, '2027-01'])).length, { timeout: 30_000 })
    .toBe(2); // К15 ensureNextMonth: 01.2027, „Счетоводство“ and „ДДС“

  // К15 "Второ tasks.refresh за същата фирма не дублира срокове и задачи."
  const again = await postRefresh(token, id, randomUUID());
  await expect.poll(async () => field<string>(await getJob(token, id, field<string>(again, 'jobId') ?? ''), 'status'), { timeout: 30_000 }).toBe('succeeded');
  const after = await deadlineRows(id);
  expect(new Set(after.map((d) => `${d.rule_code} ${d.period}`)).size).toBe(after.length);
  expect(after.filter((d) => deadlinesBefore.some((b) => b.rule_code === d.rule_code && b.period === d.period))).toHaveLength(deadlinesBefore.length);
  const openTasks = (await taskRows(id)).filter((t) => t.status === 'open');
  expect(new Set(openTasks.map((t) => t.deadline_id ?? t.finding_id)).size).toBe(openTasks.length);
  expect(openTasks.length).toBeGreaterThanOrEqual(tasksBefore.filter((t) => t.status === 'open').length);
  expect((await deadlineItems(token, id)).length).toBeGreaterThan(0);
  expect((await taskItems(token, id)).length).toBeGreaterThan(0);
  await clock.set(new Date(DEFAULT_NOW));
});
