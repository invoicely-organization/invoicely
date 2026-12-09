// INV-84 К8, К14 and К15: the background jobs in the api process, against a real Postgres and the built api, started
// and stopped by this test (the local stack of `pnpm e2e` shares one api, so a test there cannot turn the setting off,
// send SIGTERM or keep the 30 s start of checks.run, which the stack shortens). The other criteria are in
// e2e/scenarios/inv84-proverki.spec.ts and s08-lipsvashti-danni.spec.ts. Every test has its own database and its own
// api, so the tests run at the same time; К14 and К15 start checks.run 3 s after a change (CHECKS_DEBOUNCE_SECONDS),
// К8 keeps the 30 s of ADR-002 §6 правило 5. INV-225: the К15 test of SIGTERM failed once in CI with only the state
// of the job in its message; its failure now names the job as pg-boss kept it and the output of the api.
//
// Contract this file assumes (the task gives the behaviour, not these names; the test author decided them, see the PR):
// - The setting is the environment variable JOBS_ENABLED ("true" / "false"; apps/api/src/common/config);
//   CHECKS_DEBOUNCE_SECONDS (default 30) is the start of checks.run after a change.
// - With it on, the api logs a line matching /фоновите задачи са тръгнали|background jobs started/i (К14 "логът
//   казва, че фоновите задачи са тръгнали"); with it off, no such line.
// - pg-boss keeps its tables in the schema `pgboss` (ADR-003 §19): pgboss.queue (name, policy, retry_limit,
//   retry_delay, retry_backoff, expire_seconds, dead_letter) and pgboss.job (name, singleton_key, state, created_on,
//   started_on, completed_on, data), as in pg-boss 10 and later. retry_limit = attempts − 1 (see
//   apps/api/src/common/jobs/queues.test.ts for the source).
// - checks.run of a company check has singleton_key "{companyId}:company" (Agent notes).
// - The findings are in app.findings (company_id, check_code, fingerprint, status, ...; ADR-003 §17).
// - GET /api/v1/me creates the user and the workspace on the first request (INV-80); POST
//   /api/v1/workspaces/{workspaceId}/companies with Idempotency-Key creates a company (INV-82).
// Runs where Docker is (CI); in an agent session without Docker it is skipped with a message.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { hasDocker, ownStack, rows, stopApi, waitFor } from './support/own-api.mjs';

const { fetch } = globalThis;

const skip = !hasDocker && !process.env.CI ? 'INV-84 К14, К15: няма Docker; тестът върви в CI.' : false;

// Made-up data (Agent notes: "измислени ЕИК с вярна контролна цифра"; e2e/support/companies.ts).
const MARIA = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c84'; // Мария Тестова, Кантора А
const STARTED = /фоновите задачи са тръгнали|background jobs started/i;
// Фирма Б ООД without city and postal code (S-08 seed): the check gives a finding.
const firmaB = (eik, name) => ({
  eik, name, street: 'бул. „Примерен“', streetNo: '25', region: 'Пловдив', country: 'BG',
  phone: '+359 32 000 000', email: 'office@firma-b.test', startDate: '2026-11-01',
});
// ЕИК with a valid check digit (e2e/support/companies.ts EIK table).
const EIKS = ['204561239', '203456783', '205123457', '204567893'];

// A session that holds `lock table app.findings` until release(): a checks.run that writes findings waits on it.
function holdFindingsLock(container, db) {
  const child = spawn('docker', ['exec', '-i', container, 'psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', db], { stdio: ['pipe', 'ignore', 'ignore'] });
  child.stdin.write('begin;\nlock table app.findings in access exclusive mode;\n');
  return {
    release() {
      child.stdin.write('commit;\n');
      child.stdin.end();
    },
  };
}

describe('INV-84 К8, К14, К15: the background jobs in the api process', { skip, concurrency: true }, () => {
  let stack;
  let pg;
  let token;

  const newDatabase = () => stack.newDatabase();

  // One api on its own port and database. `debounce` is CHECKS_DEBOUNCE_SECONDS; without it the default 30 s.
  const startOn = (db, { jobs, debounce }) =>
    stack.startOn(db, {
      JOBS_ENABLED: jobs ? 'true' : 'false',
      ...(debounce === undefined ? {} : { CHECKS_DEBOUNCE_SECONDS: String(debounce) }),
    });

  const call = (api, method, path, body) => stack.call(api, token, method, path, body);

  // The workspace of Мария in this database (GET /me creates it on the first request, INV-80).
  async function workspaceOf(api) {
    const me = await call(api, 'GET', '/me');
    assert.equal(me.status, 200, JSON.stringify(me.body));
    return me.body.workspaces[0].id;
  }

  async function newCompany(api, workspaceId, name, eik) {
    const r = await call(api, 'POST', `/workspaces/${workspaceId}/companies`, firmaB(eik, name));
    assert.equal(r.status, 201, `creating ${name}: ${JSON.stringify(r.body)}`);
    return r.body.id;
  }

  async function patchPhone(api, companyId, phone) {
    const current = await call(api, 'GET', `/companies/${companyId}`);
    const r = await call(api, 'PATCH', `/companies/${companyId}`, { phone, version: current.body.version });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }

  const jobsOf = (db, companyId) =>
    rows(pg.name, db, `select name, state, singleton_key, to_json(created_on)#>>'{}' as created_on, to_json(started_on)#>>'{}' as started_on
      from pgboss.job where name = 'checks.run' and singleton_key = '${companyId}:company' order by created_on`);
  // What pg-boss kept for the checks.run of a company: its state, its attempts and the error of the last one.
  const attemptsOf = (db, companyId) =>
    rows(pg.name, db, `select state, retry_count, output, to_json(started_on)#>>'{}' as started_on, to_json(completed_on)#>>'{}' as completed_on
      from pgboss.job where name = 'checks.run' and singleton_key = '${companyId}:company' order by created_on`);
  // INV-225 К1: the message of a failed check of the job of a company, so the failure names its cause: the job as
  // pg-boss kept it and the end of what the api printed (a failed attempt is a line `job.attempt-failed` there).
  const whyNotDone = (db, printed, companyId) =>
    `checks.run in pgboss.job: ${JSON.stringify(attemptsOf(db, companyId))}\nthe api printed:\n${printed.slice(-6000)}`;
  const openFindings = (db, companyId) =>
    rows(pg.name, db, `select id from app.findings where company_id = '${companyId}' and check_code = 'company.missing-invoice-data' and status = 'open'`);

  before(async () => {
    stack = await ownStack('inv84');
    pg = stack.pg;
    token = stack.tokenOf(MARIA, 'maria.inv84@kantora-a.test', 'Мария Тестова');
  }, { timeout: 900_000 });

  after(async () => {
    await stack?.stop();
  });

  test('К14: with the setting on, the log says the background jobs started and the four queues have the settings of the task table, none with the pg-boss defaults', { timeout: 300_000 }, async () => {
    const db = newDatabase();
    const api = await startOn(db, { jobs: true, debounce: 3 });
    await waitFor('the line that the background jobs started', () => STARTED.test(api.out), 60_000, 300); // К14
    const q = rows(pg.name, db, `select name, policy, retry_limit, retry_delay, retry_backoff, expire_seconds, dead_letter from pgboss.queue
      where name in ('checks.run', 'checks.dead-letter', 'audit.partitions', 'jobs.cleanup') order by name`);
    const byName = Object.fromEntries(q.map((r) => [r.name, r]));
    // Task table "Опашките в тази задача" (ADR-002 §6); retry_limit = Опити − 1, delays in seconds.
    assert.deepEqual(
      { ...byName['checks.run'] },
      { name: 'checks.run', policy: 'stately', retry_limit: 2, retry_delay: 10, retry_backoff: true, expire_seconds: 120, dead_letter: 'checks.dead-letter' },
    ); // К14: 3, 10 s нарастваща, 2 min; К11 dead letter; ADR-002 §6 правило 5 stately
    assert.deepEqual([byName['checks.dead-letter']?.retry_limit, byName['checks.dead-letter']?.retry_delay, byName['checks.dead-letter']?.retry_backoff, byName['checks.dead-letter']?.expire_seconds], [4, 60, false, 60]); // К14: 5, 1 min, 1 min
    assert.deepEqual([byName['audit.partitions']?.retry_limit, byName['audit.partitions']?.retry_delay, byName['audit.partitions']?.retry_backoff, byName['audit.partitions']?.expire_seconds], [2, 3600, false, 300]); // К14: 3, 1 h, 5 min
    assert.deepEqual([byName['jobs.cleanup']?.retry_limit, byName['jobs.cleanup']?.retry_delay, byName['jobs.cleanup']?.retry_backoff, byName['jobs.cleanup']?.expire_seconds], [1, 600, false, 300]); // К14: 2, 10 min, 5 min
    await stopApi(api);
  });

  test('К14: with the setting off, the api answers requests but takes no background job', { timeout: 300_000 }, async () => {
    const db = newDatabase();
    let api = await startOn(db, { jobs: false, debounce: 3 });
    assert.equal((await fetch(`${api.url}/health`)).status, 200); // К14 "api отговаря на заявки"
    const id = await newCompany(api, await workspaceOf(api), 'Фирма Б ООД', EIKS[0]);
    // The job is enqueued in the transaction of the change (task т. 1), but nobody takes it.
    assert.equal(jobsOf(db, id).length, 1, 'creating the company enqueues one checks.run'); // Agent notes
    await sleep(18_000); // past the 3 s start of the job plus 15 s
    assert.deepEqual(jobsOf(db, id).map((j) => j.state), ['created']); // К14 "не взима фонови задачи"
    assert.deepEqual(openFindings(db, id), []);
    assert.equal(STARTED.test(api.out), false, 'with the setting off the log must not say the background jobs started');
    await stopApi(api);
    // The same code with the setting on takes it: the split is a setting, not code (task т. 1).
    api = await startOn(db, { jobs: true, debounce: 3 });
    await waitFor('the job taken once the setting is on', () => openFindings(db, id).length === 1, 120_000);
    await stopApi(api);
  });

  test('К8: five changes of the company in 20 seconds run checks.run with key {companyId}:company once, about 30 s after the first change', { timeout: 300_000 }, async () => {
    const db = newDatabase();
    const api = await startOn(db, { jobs: true }); // CHECKS_DEBOUNCE_SECONDS not set: the 30 s of ADR-002 §6
    const id = await newCompany(api, await workspaceOf(api), 'Фирма Б ООД', EIKS[1]);
    await waitFor('the run of the creation over', () => jobsOf(db, id).some((j) => j.state === 'completed'), 120_000);
    const firstAt = Date.now();
    for (let i = 1; i <= 5; i += 1) {
      await patchPhone(api, id, `+359 32 000 01${i}`); // К8: "сменя фирмата 5 пъти"
      if (i < 5) await sleep(4_000); // 5 changes within 20 s
    }
    const after = (j) => Date.parse(j.created_on) >= firstAt - 2_000;
    await waitFor('the run of the changes over', () => jobsOf(db, id).filter(after).some((j) => j.state === 'completed'), 120_000);
    await sleep(10_000); // nothing else comes after it
    const runs = jobsOf(db, id).filter(after);
    assert.equal(runs.length, 1, JSON.stringify(runs)); // К8: "върви веднъж"
    const delayS = (Date.parse(runs[0].started_on) - firstAt) / 1000;
    // К8: "около 30 s след първата промяна" (ADR-002 §6 правило 5: "с начало след 30 s"); pg-boss polls every few s.
    assert.ok(delayS >= 28 && delayS <= 45, `checks.run started ${delayS} s after the first change`);
    await stopApi(api);
  });

  test('К15: on SIGTERM while checks.run runs, the api takes no new job, waits for the running one and stops; INV-225 К1, К2: the job is done on its first attempt, and a failure of that check names the job and the output of the api', { timeout: 420_000 }, async () => {
    const db = newDatabase();
    const api = await startOn(db, { jobs: true, debounce: 3 });
    const workspaceId = await workspaceOf(api);
    const lock = holdFindingsLock(pg.name, db);
    let released = false;
    try {
      const a = await newCompany(api, workspaceId, 'Фирма Б ООД', EIKS[2]);
      await waitFor('checks.run of the company running', () => jobsOf(db, a).some((j) => j.state === 'active'), 90_000);
      const b = await newCompany(api, workspaceId, 'Фирма А ЕООД', EIKS[3]); // its checks.run becomes due 3 s later, while the api stops
      process.kill(-api.child.pid, 'SIGTERM');
      await sleep(15_000);
      assert.equal(api.exited, false, `the api stopped without waiting for the running job; it printed:\n${api.out.slice(-3000)}`); // К15 "изчаква текущата"
      assert.deepEqual(jobsOf(db, b).map((j) => j.state), ['created']); // К15 "не взима нови фонови задачи"
      lock.release();
      released = true;
      await waitFor('the api stopped after the job', () => api.exited, 120_000, 200); // К15 "и спира"
      // The running job finished, on its first attempt (INV-225 К2). When it did not, the failure names why (INV-225 К1).
      const printed = api.out;
      const why = whyNotDone(db, printed, a);
      assert.deepEqual(jobsOf(db, a).map((j) => j.state), ['completed'], why);
      assert.deepEqual(attemptsOf(db, a).map((j) => j.retry_count), [0], why);
      // INV-225 К1: the message has what pg-boss kept for the job and the last lines the api printed.
      assert.match(why, /"state":"completed","retry_count":0,"output":/);
      assert.match(why, /"started_on":"\d{4}-.*"completed_on":"\d{4}-/);
      assert.ok(printed.length > 0 && why.endsWith(printed.slice(-6000)), 'the message ends with the last 6000 characters of the output of the api');
      assert.equal(openFindings(db, a).length, 1);
    } finally {
      if (!released) lock.release();
    }
  });

  test('К15: a checks.run interrupted anyway runs again after its limit and makes no second finding', { timeout: 600_000 }, async () => {
    const db = newDatabase();
    let api = await startOn(db, { jobs: true, debounce: 3 });
    const lock = holdFindingsLock(pg.name, db);
    let released = false;
    try {
      const c = await newCompany(api, await workspaceOf(api), 'Фирма Б ООД', EIKS[0]);
      await waitFor('checks.run of the company running', () => jobsOf(db, c).some((j) => j.state === 'active'), 90_000);
      await stopApi(api, 'SIGKILL'); // interrupted: the process dies in the middle of the job
      lock.release();
      released = true;
      api = await startOn(db, { jobs: true, debounce: 3 });
      // ADR-013 "Спиране без загуба": "пуска се пак след лимита си" (2 min for checks.run).
      await waitFor('the interrupted job run again', () => jobsOf(db, c).some((j) => j.state === 'completed'), 420_000, 2000);
      assert.equal(openFindings(db, c).length, 1); // К15 "не прави втора находка"
      assert.equal(rows(pg.name, db, `select id from app.findings where company_id = '${c}' and check_code = 'company.missing-invoice-data'`).length, 1);
    } finally {
      if (!released) lock.release();
      await stopApi(api);
    }
  });
});
