// INV-84 К8, К14 and К15: the background jobs in the api process, against a real Postgres and the built api, started
// and stopped by this test (the local stack of `pnpm e2e` shares one api, so a test there cannot turn the setting off,
// send SIGTERM or keep the 30 s start of checks.run, which the stack shortens). The other criteria are in
// e2e/scenarios/inv84-proverki.spec.ts and s08-lipsvashti-danni.spec.ts. Every test has its own database and its own
// api, so the tests run at the same time; К14 and К15 start checks.run 3 s after a change (CHECKS_DEBOUNCE_SECONDS),
// К8 keeps the 30 s of ADR-002 §6 правило 5.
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
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = join(root, 'apps/api');
const PG_IMAGE = 'postgres:17-alpine';
const KID = 'invoicely-probe84-key-1';

const hasDocker = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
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

function docker(args, timeout = 300_000) {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout }).trim();
}

async function startPostgres() {
  const name = `invoicely-inv84-${randomUUID().slice(0, 8)}`;
  docker(['run', '-d', '--rm', '--name', name, '-e', `POSTGRES_PASSWORD=${randomBytes(12).toString('hex')}`, '-p', '127.0.0.1::5432', PG_IMAGE], 600_000);
  const mapped = docker(['port', name, '5432/tcp']).split('\n')[0];
  const port = Number(mapped.slice(mapped.lastIndexOf(':') + 1));
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (spawnSync('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']).status === 0) return { name, port };
    await sleep(500);
  }
  throw new Error(`Postgres in ${name} did not become ready`);
}

function psqlOk(container, script, db = 'postgres') {
  const r = spawnSync('docker', ['exec', '-i', container, 'psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', db], { input: script, encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, `psql failed:\n${r.stderr}\nscript:\n${script}`);
  return (r.stdout ?? '').trim();
}

function rows(container, db, query) {
  return JSON.parse(psqlOk(container, `select coalesce(json_agg(t), '[]'::json) from (${query}) t;`, db));
}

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

async function freePort() {
  return new Promise((res, rej) => {
    const srv = createNetServer();
    srv.once('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => res(port));
    });
  });
}

function dbUrl(user, password, port, db) {
  const u = new URL(`postgresql://127.0.0.1/${db}`);
  u.port = String(port);
  u.username = user;
  u.password = password;
  return u.href;
}

function startApi(buildDir, env) {
  const child = spawn('node', [join(buildDir, 'main.js')], { cwd: apiDir, detached: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const proc = { child, out: '', exited: false, code: null, signal: null };
  child.stdout.on('data', (d) => (proc.out += d));
  child.stderr.on('data', (d) => (proc.out += d));
  child.on('exit', (code, signal) => {
    proc.exited = true;
    proc.code = code;
    proc.signal = signal;
  });
  return proc;
}

async function waitReady(proc, url, ms = 180_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline && !proc.exited) {
    try {
      if ((await fetch(`${url}/health/ready`)).status === 200) return true;
    } catch {
      // not listening yet
    }
    await sleep(300);
  }
  return false;
}

async function stopApi(proc, signal = 'SIGTERM', ms = 30_000) {
  if (!proc || proc.exited) return;
  try {
    process.kill(-proc.child.pid, signal);
  } catch {
    return;
  }
  const deadline = Date.now() + ms;
  while (!proc.exited && Date.now() < deadline) await sleep(100);
}

async function waitFor(what, fn, ms, step = 1000) {
  const deadline = Date.now() + ms;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await sleep(step);
  }
  assert.fail(`${what}: not within ${ms / 1000} s`);
}

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
function signJwt(payload, privateKey) {
  const head = b64url({ alg: 'ES256', typ: 'JWT', kid: KID });
  const body = b64url(payload);
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `${head}.${body}.${sig.toString('base64url')}`;
}

describe('INV-84 К8, К14, К15: the background jobs in the api process', { skip, concurrency: true }, () => {
  const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ownerPw = randomBytes(12).toString('hex');
  const apiPw = randomBytes(12).toString('hex');
  const apis = [];
  let pg;
  let buildDir;
  let jwks;
  let supabaseUrl;
  let token;
  let dbCount = 0;

  // A database of its own for one test (the roles are shared), with the migrations of the api run at its start.
  function newDatabase() {
    dbCount += 1;
    const db = `inv84_${dbCount}`;
    psqlOk(pg.name, `create database ${db} owner app_owner;`);
    return db;
  }

  // One api on its own port and database. `debounce` is CHECKS_DEBOUNCE_SECONDS; without it the default 30 s.
  async function startOn(db, { jobs, debounce }) {
    const port = await freePort();
    const e = { ...process.env, NO_COLOR: '1' };
    for (const k of ['DATABASE_URL', 'MIGRATIONS_DATABASE_URL', 'PORT', 'SUPABASE_URL', 'JOBS_ENABLED', 'CHECKS_DEBOUNCE_SECONDS', 'INVOICELY_TEST_STACK']) delete e[k];
    const env = {
      ...e,
      PORT: String(port),
      SUPABASE_URL: supabaseUrl,
      MIGRATIONS_DATABASE_URL: dbUrl('app_owner', ownerPw, pg.port, db),
      DATABASE_URL: dbUrl('app_api', apiPw, pg.port, db),
      JOBS_ENABLED: jobs ? 'true' : 'false',
      ...(debounce === undefined ? {} : { CHECKS_DEBOUNCE_SECONDS: String(debounce) }),
    };
    const api = startApi(buildDir, env);
    api.url = `http://127.0.0.1:${port}`;
    apis.push(api);
    assert.ok(await waitReady(api, api.url), `the api did not start (JOBS_ENABLED=${jobs}); it printed:\n${api.out.slice(-4000)}`);
    return api;
  }

  async function call(api, method, path, body) {
    const headers = { authorization: `Bearer ${token}` };
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      headers['idempotency-key'] = randomUUID();
    }
    const r = await fetch(`${api.url}/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, body: text === '' ? null : JSON.parse(text) };
  }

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
  const openFindings = (db, companyId) =>
    rows(pg.name, db, `select id from app.findings where company_id = '${companyId}' and check_code = 'company.missing-invoice-data' and status = 'open'`);

  before(async () => {
    pg = await startPostgres();
    psqlOk(pg.name, [
      'create role anon nologin noinherit;',
      'create role authenticated nologin noinherit;',
      `create role app_owner login createrole bypassrls password '${ownerPw}';`,
      'grant create on database postgres to app_owner;',
      `create role app_api login nobypassrls password '${apiPw}';`,
    ].join('\n'));
    buildDir = mkdtempSync(join(apiDir, '.e2e-inv84-'));
    execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json', '--outDir', buildDir], { cwd: apiDir, stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 });
    assert.ok(existsSync(join(buildDir, 'main.js')), 'the api build has no main.js');
    jwks = createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/auth/v1/.well-known/jwks.json') {
        const jwk = keys.publicKey.export({ format: 'jwk' });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ keys: [{ ...jwk, kid: KID, alg: 'ES256', use: 'sig', key_ops: ['verify'] }] }));
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' }).end('{}');
    });
    await new Promise((res, rej) => {
      jwks.once('error', rej);
      jwks.listen(0, '127.0.0.1', res);
    });
    supabaseUrl = `http://127.0.0.1:${jwks.address().port}`;
    const iat = Math.floor(Date.now() / 1000);
    token = signJwt({
      iss: `${supabaseUrl}/auth/v1`, sub: MARIA, aud: 'authenticated', exp: iat + 7200, iat, email: 'maria.inv84@kantora-a.test', phone: '',
      app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { full_name: 'Мария Тестова' }, role: 'authenticated',
      aal: 'aal1', amr: [{ method: 'password', timestamp: iat }], session_id: randomUUID(), is_anonymous: false,
    }, keys.privateKey);
    // The migrations also create roles of the whole server (app_worker, audit_writer). One api runs them first, so the
    // tests that start at the same time on their own databases do not create them twice.
    await stopApi(await startOn(newDatabase(), { jobs: false }));
  }, { timeout: 900_000 });

  after(async () => {
    await Promise.all(apis.map((api) => stopApi(api, 'SIGKILL')));
    jwks?.close();
    if (pg) spawnSync('docker', ['rm', '-f', pg.name], { stdio: 'ignore' });
    if (buildDir) rmSync(buildDir, { recursive: true, force: true });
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

  test('К15: on SIGTERM while checks.run runs, the api takes no new job, waits for the running one and stops', { timeout: 420_000 }, async () => {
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
      assert.deepEqual(jobsOf(db, a).map((j) => j.state), ['completed']); // the running job finished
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
