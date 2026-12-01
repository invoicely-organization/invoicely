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
  whileRefreshHeld,
  postRefresh,
  refreshJobCount,
  reminderItems,
  runNightly,
  short,
  taskItems,
  taskRows,
  waitDeadlines,
  waitTasks,
  insertTxOf,
} from '../support/deadlines';
import { acceptTransfer, requested, seedThree, workspaceOfCompany } from '../support/transfers';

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

test('К1, К2, К3, К4, К10, К11, К12: a new company with ДДС, employees and start 01.09.2026 has its deadlines within a minute without a button, each with the version of its rule; „Провери сега“ refreshes it within 10 seconds, and a second press while it runs gets the same jobId', async ({ kantora }) => {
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
  // К10: "Създаването пуска enqueueCompanyRefresh в същата транзакция": the company and the operation of its refresh
  // were inserted by one transaction (the job is sent through the same transaction as its operation), so a refused save
  // leaves no refresh in the queue.
  const ops = await query<{ id: string }>("select id::text as id from app.operations where company_id = $1 and kind = 'tasks.refresh' order by created_at", [id]);
  expect(ops.length).toBe(1);
  const companyTx = await insertTxOf('companies', id);
  expect(companyTx).toHaveLength(1);
  expect(await insertTxOf('operations', ops[0]?.id ?? '')).toEqual(companyTx);
  expect(await refreshJobCount(id)).toBe(1);

  // К11, К12 on the same company.
  const before = field<string>(await getState(token, id), 'refreshedAt');
  expect(before).toBeTruthy();

  // К12: hold the state row of the company, so the refresh that runs waits on it.
  let jobId: string | undefined;
  await whileRefreshHeld(id, async () => {
    const since = (await query<{ now: string }>('select now()::text as now'))[0]?.now ?? '-infinity';
    const first = await postRefresh(token, id);
    expect(first.status, JSON.stringify(first.body)).toBe(202);
    jobId = field<string>(first, 'jobId');
    expect(jobId).toMatch(/^[0-9a-f-]{36}$/);
    const second = await postRefresh(token, id); // a new press: a new key
    expect(second.status).toBe(202);
    expect(field<string>(second, 'jobId')).toBe(jobId); // К12 "API връща същия jobId"
    expect(field<string>(await getState(token, id), 'refreshJobId')).toBe(jobId); // К12: the screen keeps the button off
    expect(await refreshJobCount(id, since)).toBe(1); // К12 "нова не тръгва"
  });

  // К11: "до 10 секунди ... часът се сменя".
  await expect.poll(async () => field<string>(await getJob(token, id, jobId ?? ''), 'status'), { timeout: 10_000 }).toBe('succeeded');
  const state = await getState(token, id);
  expect(field<string>(state, 'refreshedAt')).not.toBe(before);
  expect(field<string | null>(state, 'refreshJobId')).toBeNull();
  // The result of the job is its time; a run of the checks that ends right after it may move the time of the state on.
  const done = field<{ refreshedAt: string }>(await getJob(token, id, jobId ?? ''), 'result')?.refreshedAt ?? '';
  expect(Date.parse(done)).toBeGreaterThan(Date.parse(before ?? ''));
  expect(Date.parse(field<string>(state, 'refreshedAt') ?? '')).toBeGreaterThanOrEqual(Date.parse(done));
});

test('К5: no VAT registration gives no VAT deadline; "ДДС регистрация от" 01.11.2026 starts at 11.2026; a registration ended on 15.10.2026 ends at 10.2026', async ({ kantora }) => {
  test.setTimeout(150_000);
  const { maria, token, id: noVat } = await setup(kantora, FIRMA_B);
  const from1101 = await createCompany(token, maria.workspaceId, { ...FIRMA_V, vatRegisteredFrom: '2026-11-01', startDate: '2026-09-01' });
  const ended = await createCompany(token, maria.workspaceId, { ...FIRMA_A, eik: EIK.firmaG, name: 'Фирма Г ЕООД', vatNumber: `BG${EIK.firmaG}` });
  const [items, from1101Items] = await Promise.all([
    waitDeadlines(token, noVat, (d) => d.length > 0),
    waitDeadlines(token, from1101, (d) => d.length > 0),
    waitDeadlines(token, ended, (d) => d.length > 0),
  ]);
  expect(items.filter((d) => d.ruleCode === 'vat_return')).toEqual([]); // К5
  const vat = from1101Items.filter((d) => d.ruleCode === 'vat_return');
  expect(vat[0] && short(vat[0])).toBe('vat_return 2026-11 2026-12-14'); // К5

  await query('update app.companies set vat_deregistered_at = $2 where id = $1', [ended, '2026-10-15']); // no field on a screen yet
  expect((await postRefresh(token, ended)).status).toBe(202);
  const last = await waitDeadlines(token, ended, (d) => d.filter((x) => x.ruleCode === 'vat_return').at(-1)?.period === '2026-10');
  expect(last.filter((d) => d.ruleCode === 'vat_return').map(short).at(-1)).toBe('vat_return 2026-10 2026-11-16'); // К5
});

test('К6, К11: "Има служители" is on for a new company; off, saved: within a minute обр. 1 и обр. 6 leave the deadlines and the tasks; on, saved and „Провери сега": within 10 seconds they are back and the time is new', async ({ kantora }) => {
  test.setTimeout(180_000);
  const { token, id } = await setup(kantora);
  expect(field<boolean>(await call(token, 'GET', `/companies/${id}`), 'hasEmployees')).toBe(true); // К6
  await waitTasks(token, id, (t) => forms(t).length > 0);

  await patch(token, id, { hasEmployees: false });
  await waitDeadlines(token, id, (d) => d.length > 0 && forms(d).length === 0, 60_000); // К6 "до минута ... изчезват"
  await waitTasks(token, id, (t) => forms(t).length === 0, 60_000);
  expect((await taskRows(id)).filter((t) => t.kind === 'deadline' && t.status === 'closed').length).toBeGreaterThan(0);

  const before = field<string>(await getState(token, id), 'refreshedAt');
  await patch(token, id, { hasEmployees: true });
  expect((await postRefresh(token, id)).status).toBe(202);
  const back = await waitDeadlines(token, id, (d) => forms(d).length === 5, 10_000); // К11 "до 10 секунди"; К6 "се връщат"
  expect(back.map(short)).toEqual(FIRMA_A_DEADLINES);
  expect(field<string>(await getState(token, id), 'refreshedAt')).not.toBe(before); // К11 "часът се сменя"
  await waitTasks(token, id, (t) => forms(t).length === 5, 10_000);
});

test('К7, К8, К9: „Задачи“ has the deadlines by date, the finding task last, the red ones marked, no reminder; filling the missing data closes the finding and its task with "причината изчезна"; a finding marked „Наред е“ closes its task too', async ({ kantora }) => {
  test.setTimeout(180_000);
  const noCity = { ...FIRMA_A, city: undefined, postalCode: undefined };
  const { maria, token, id } = await setup(kantora, noCity);
  const other = await createCompany(token, maria.workspaceId, { ...noCity, eik: EIK.firmaG, name: 'Фирма Г ЕООД', vatNumber: `BG${EIK.firmaG}` });
  await Promise.all([waitOpen(id), waitOpen(other)]);
  await Promise.all([
    waitTasks(token, id, (t) => t.some((x) => x.kind === 'finding'), 60_000),
    waitTasks(token, other, (t) => t.some((x) => x.kind === 'finding'), 60_000),
  ]);

  // К7, К8 on the first company, before its data is filled.
  const tasks = await taskItems(token, id);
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

  await patch(token, id, { city: 'София', postalCode: '1000' });
  await waitTasks(token, id, (t) => t.length > 0 && !t.some((x) => x.kind === 'finding'), 60_000); // К9 "излиза от „Задачи“"
  const closed = (await taskRows(id)).filter((t) => t.kind === 'finding');
  expect(closed.map((t) => [t.status, t.closed_reason])).toEqual([['closed', 'cause_gone']]); // К9 "причината изчезна"

  const f = await waitOpen(other);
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
  await runNightly([id]); // "тестът я вика направо"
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

test('К10 and INV-87 К10: the refresh of the deadlines (tasks.refresh) queued or running does not hold „Приеми“ of a move: it is no import, batch or export (ADR-004 S12 т. 5)', async ({ kantora }) => {
  const s = await seedThree(kantora);
  // The refresh that the creation sent (К10) ended, so the one of this test is the only one of the company.
  await expect.poll(async () => field<string | null>(await getState(s.maria.token, s.firmaA), 'refreshJobId'), { timeout: 30_000 }).toBeNull();
  const transferId = await requested(s.maria.token, s.firmaA, s.ivan.email);
  const [op] = await query<{ id: string }>(
    `insert into app.operations (id, company_id, kind, status, requested_by)
     values (app.uuid_v7(), $1, 'tasks.refresh', 'running', $2) returning id::text as id`,
    [s.firmaA, s.maria.userId],
  );
  try {
    const r = await acceptTransfer(s.ivan.token, s.ivan.workspaceId, transferId);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await workspaceOfCompany(s.firmaA)).toBe(s.ivan.workspaceId);
  } finally {
    await query("update app.operations set status = 'succeeded', finished_at = now() where id = $1", [op?.id]);
  }
});
