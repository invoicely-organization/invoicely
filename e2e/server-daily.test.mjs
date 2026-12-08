// INV-221 К5, К11, К13, К23, К24 and К25: the start of the api, the daily work of the whole server, the open
// connection and the spare part of the audit log, against a real Postgres and the built api this test starts itself
// (e2e/support/own-api.mjs): the local stack of `pnpm e2e` shares one api and one database, where a start, a first
// request of the day and a missing part of the audit log cannot be shown. The other criteria are in
// e2e/scenarios/inv221-survur.spec.ts, e2e/skeleton.test.mjs (К21, К22), apps/api (К12, К18, К19) and apps/web (К2–К4).
//
// К23 says "частите стигат до 2027-03, часовникът е 01.04.2027": the time of an audit row is the clock of the
// database (app.audit_row, migration 0001: clock_timestamp()), which a test cannot move. The same state, "no part for
// the month of the record", is made here by taking the part of the current month off the table before the write.
// Runs where Docker is (CI); in a session without Docker it is skipped with a message.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { hasDocker, ownStack, psql, psqlOk, rows, stopApi, waitFor } from './support/own-api.mjs';

const skip = !hasDocker && !process.env.CI ? 'INV-221 К5, К11, К13, К23–К25: няма Docker; тестът върви в CI.' : false;

// Made-up people and firms (ЕИК with a valid check digit, e2e/support/companies.ts).
const MARIA = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4221';
const IVAN = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4222';
const STARTED = /background jobs started/i;
const DAILY = ['audit.partitions', 'jobs.cleanup', 'tasks.nightly'];
const firma = (eik, name) => ({
  eik, name, street: 'бул. „Примерен“', streetNo: '25', city: 'Пловдив', postalCode: '4000', region: 'Пловдив', country: 'BG',
  phone: '+359 32 000 000', email: 'office@firma-a.test', startDate: '2026-11-01',
});

describe('INV-221: the start, the daily work of the server, the open connection and the spare part of the audit', { skip, concurrency: true }, () => {
  let stack;
  let pg;
  let maria;
  let ivan;

  const jobsOf = (db, names = DAILY) =>
    rows(pg.name, db, `select name, state from pgboss.job where name in (${names.map((n) => `'${n}'`).join(', ')}) order by name`);

  before(async () => {
    stack = await ownStack('inv221');
    pg = stack.pg;
    maria = stack.tokenOf(MARIA, 'maria.inv221@kantora-a.test', 'Мария Тестова');
    ivan = stack.tokenOf(IVAN, 'ivan.inv221@kantora-b.test', 'Иван Тестов');
  }, { timeout: 900_000 });

  after(async () => {
    await stack?.stop();
  });

  test('К5: when the api starts, and starts again, no tasks.nightly, jobs.cleanup or audit.partitions is in the queues', { timeout: 300_000 }, async () => {
    const db = stack.newDatabase();
    let api = await stack.startOn(db, { JOBS_ENABLED: 'true' });
    await waitFor('the line that the background jobs started', () => STARTED.test(api.out), 60_000, 300);
    await sleep(5_000); // a job sent by the start would be there by now
    assert.deepEqual(jobsOf(db), []); // К5
    await stopApi(api);
    api = await stack.startOn(db, { JOBS_ENABLED: 'true' });
    await waitFor('the line that the background jobs started', () => STARTED.test(api.out), 60_000, 300);
    await sleep(5_000);
    assert.deepEqual(jobsOf(db), []); // К5: a second start (the api woke up) sends none either
    await stopApi(api);
  });

  test('К11: the first GET /me of the day in the whole server sends one jobs.cleanup and one audit.partitions; the next ones, also of another user and after a restart, send none', { timeout: 300_000 }, async () => {
    const db = stack.newDatabase();
    // The jobs are sent but not taken, so every one sent stays to be counted.
    let api = await stack.startOn(db, { JOBS_ENABLED: 'false' });
    const first = await stack.call(api, maria, 'GET', '/me');
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const daily = ['audit.partitions', 'jobs.cleanup'];
    await waitFor('the daily work of the server in the queues', () => jobsOf(db, daily).length === 2, 30_000, 300);
    assert.deepEqual(jobsOf(db, daily).map((j) => j.name), daily); // К11: "по една"
    assert.equal((await stack.call(api, maria, 'GET', '/me')).status, 200);
    assert.equal((await stack.call(api, ivan, 'GET', '/me')).status, 200);
    await sleep(4_000);
    assert.deepEqual(jobsOf(db, daily).map((j) => j.name), daily); // К11: "при следващ GET /me същия ден не се слагат"
    await stopApi(api);
    api = await stack.startOn(db, { JOBS_ENABLED: 'false' }); // the api slept and woke up the same day
    assert.equal((await stack.call(api, maria, 'GET', '/me')).status, 200);
    await sleep(4_000);
    assert.deepEqual(jobsOf(db, daily).map((j) => j.name), daily);
    assert.deepEqual(jobsOf(db, ['tasks.nightly']), []); // the night of every workspace is not sent by a login
    await stopApi(api);
  });

  test('К13: after 60 seconds without requests the pool of the api still has an open connection, and the next request uses it', { timeout: 300_000 }, async () => {
    const db = stack.newDatabase();
    const api = await stack.startOn(db, { JOBS_ENABLED: 'false' });
    assert.equal((await stack.call(api, maria, 'GET', '/me')).status, 200);
    const open = () =>
      rows(pg.name, db, `select pid, extract(epoch from now() - backend_start)::int as age from pg_stat_activity
        where datname = '${db}' and application_name = 'invoicely-api' order by backend_start`);
    await sleep(65_000); // К13: "не е получавал заявки 60 секунди"
    const idle = open();
    assert.ok(idle.length >= 1, 'the pool closed every connection during the pause'); // К13
    assert.equal((await stack.call(api, maria, 'GET', '/me')).status, 200);
    const after = open();
    // The connection that waited is still the one of the pool.
    assert.ok(idle.every((c) => after.some((x) => x.pid === c.pid)), JSON.stringify({ idle, after }));
    assert.ok(after.some((c) => c.age >= 60), JSON.stringify(after));
    await stopApi(api);
  });

  test('К23, К24: without a part for the month of the record a bank account is still added and its audit row is in the spare part; audit.partitions then makes the parts and moves the row unchanged', { timeout: 420_000 }, async () => {
    const db = stack.newDatabase();
    // First an api that sends jobs but takes none: the row stays in the spare part until К24.
    let api = await stack.startOn(db, { JOBS_ENABLED: 'false' });
    const month = psqlOk(pg.name, "select to_char(now() at time zone 'UTC', 'YYYY_MM');", db);
    // "В audit_log няма част за месеца на записа": the part of this month is taken off the table (see the top).
    psqlOk(pg.name, `alter table app.audit_log detach partition app.audit_log_${month}; alter table app.audit_log_${month} rename to audit_log_taken_off;`, db);

    const me = await stack.call(api, maria, 'GET', '/me');
    assert.equal(me.status, 200, JSON.stringify(me.body));
    const company = await stack.call(api, maria, 'POST', `/workspaces/${me.body.workspaces[0].id}/companies`, firma('204561239', 'Фирма А ЕООД'));
    assert.equal(company.status, 201, JSON.stringify(company.body));
    const account = await stack.call(api, maria, 'POST', `/companies/${company.body.id}/bank-accounts`, { iban: 'BG21STSA93000012345678', bankName: 'Банка ДСК' });
    assert.equal(account.status, 201, JSON.stringify(account.body)); // К23: "отговорът е 201"
    assert.equal(rows(pg.name, db, `select id from app.bank_accounts where id = '${account.body.id}'`).length, 1); // К23: "сметката е записана"

    const auditOf = (table) =>
      rows(pg.name, db, `select to_jsonb(a) as row from ${table} a where a.table_name = 'bank_accounts' and a.row_id = '${account.body.id}' and a.action = 'insert'`);
    const inSpare = auditOf('app.audit_log_default');
    assert.equal(inSpare.length, 1, 'the audit row of the account is not in the spare part'); // К23

    // К24: audit.partitions runs (the first GET /me of the day sent it; an api that takes jobs takes it now).
    await stopApi(api);
    api = await stack.startOn(db, { JOBS_ENABLED: 'true' });
    await waitFor('audit.partitions done', () => jobsOf(db, ['audit.partitions']).some((j) => j.state === 'completed'), 120_000);
    const expected = rows(pg.name, db, `select 'audit_log_' || to_char(date_trunc('month', now() at time zone 'UTC') + make_interval(months => i), 'YYYY_MM') as part
      from generate_series(0, 3) i`).map((r) => r.part);
    const parts = rows(pg.name, db, `select c.relname as part from pg_inherits i join pg_class c on c.oid = i.inhrelid
      where i.inhparent = 'app.audit_log'::regclass`).map((r) => r.part);
    for (const part of expected) assert.ok(parts.includes(part), `no part ${part}; the parts are ${parts.join(', ')}`); // К24: this month and the next 3
    assert.ok(parts.includes('audit_log_default'), 'the spare part is gone');
    assert.deepEqual(auditOf(`app.audit_log_${month}`), inSpare); // К24: "със същото съдържание"
    assert.equal(rows(pg.name, db, 'select 1 as x from app.audit_log_default limit 1').length, 0); // К24: "резервната част е празна"
    // No row of the history is lost: the table has every row that was in the spare part.
    assert.equal(auditOf('app.audit_log').length, 1);
    await stopApi(api);
  });

  test('К25: app_api and app_worker may not read, change or delete a row of the spare part directly, as of a monthly part', { timeout: 300_000 }, async () => {
    const db = stack.newDatabase();
    await stopApi(await stack.startOn(db, { JOBS_ENABLED: 'false' }));
    const month = psqlOk(pg.name, "select to_char(now() at time zone 'UTC', 'YYYY_MM');", db);
    for (const role of ['app_api', 'app_worker']) {
      for (const part of ['audit_log_default', `audit_log_${month}`]) {
        for (const statement of [
          `select count(*) from app.${part}`,
          `update app.${part} set actor_kind = 'system'`,
          `delete from app.${part}`,
          `insert into app.${part} (id, at, actor_kind, action, event_kind) values (app.uuid_v7(), now(), 'system', 'event', 'login')`,
        ]) {
          const r = psql(pg.name, `set role ${role};\n${statement};`, db);
          assert.equal(r.ok, false, `${role} ran "${statement}"`); // К25: "базата отказва"
          assert.match(r.err, /permission denied/, `${role}, "${statement}": ${r.err}`);
        }
      }
    }
    // The same protections as a monthly part: RLS on and forced, the same policies, no grant to a role of the app.
    const protections = (part) =>
      rows(pg.name, db, `select c.relrowsecurity as rls, c.relforcerowsecurity as forced, pg_get_userbyid(c.relowner) as owner,
          (select coalesce(json_agg(json_build_object('cmd', p.cmd, 'roles', p.roles::text, 'check', p.with_check) order by p.cmd), '[]'::json)
             from pg_policies p where p.schemaname = 'app' and p.tablename = c.relname) as policies,
          (select count(*)::int from information_schema.role_table_grants g
            where g.table_schema = 'app' and g.table_name = c.relname and g.grantee in ('app_api', 'app_worker', 'PUBLIC')) as grants
        from pg_class c where c.oid = 'app.${part}'::regclass`)[0];
    assert.deepEqual(protections('audit_log_default'), protections(`audit_log_${month}`)); // т. 9: "със същите права и защити"
    assert.equal(protections('audit_log_default').rls && protections('audit_log_default').forced, true);
  });
});
