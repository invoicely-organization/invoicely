// INV-76: the closed database: schema app, roles, RLS and the audit. This file: К1–К12, К14 and К16 against a real
// Postgres (no change in .github/: the test starts Postgres itself in Docker, which the GitHub runner has).
// К13 is in closed-database-start-failures.test.mjs, К15 in closed-database-render.test.mjs.
//
// Contract this file assumes (the task gives the behaviour, not these names; say so in the PR if it differs, and the
// test author decides):
// - Migrations run when the api starts (К11, ADR-013 "В разработката"): the test builds apps/api and runs
//   `node <build>/main.js` with MIGRATIONS_DATABASE_URL (role app_owner) and DATABASE_URL (role app_api); this is how the
//   test migrates the database. The build goes into a temp folder inside apps/api, at the depth of apps/api/dist, so
//   paths relative to the build resolve as from dist.
// - The migration files are the committed SQL of drizzle-kit (ADR-003 §23) in packages/db/migrations/ (or
//   packages/db/drizzle/), one `<name>.sql` per migration; the log of the start names each executed one by `<name>`.
// - The line that the api listens matches /listen|successfully started|слуша/i (Nest prints "Nest application
//   successfully started").
// - The role check (К3) is `pnpm --filter @invoicely/db run check:roles`, run from the root with MIGRATIONS_DATABASE_URL and
//   DATABASE_URL of the database to check: exit code 0 when green, non-zero when red, and its output names each
//   violation and its table (or role).
// - The audit function is `app.audit_event(kind text, details jsonb)` (ADR-003 §19).
// - `changes` of an insert is the new row as JSON with the column names as keys (ADR-003 §19: "при INSERT новия ред").
// - The roles: as on staging (Agent notes, 30.11.2026) the test creates app_owner (LOGIN, CREATEROLE, BYPASSRLS, CREATE
//   on the database `postgres`) and app_api (LOGIN, NOBYPASSRLS), plus Supabase's anon and authenticated; the migration
//   creates app_worker and audit_writer, because on staging they do not exist yet.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch, AbortSignal } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = join(root, 'apps/api');
const PG_IMAGE = 'postgres:17-alpine';

// Made-up data only (Agent notes: "Seed само с измислени данни: Кантора А и Кантора Б, потребители с имейли на .test").
// UUID v7 (ADR-003 §1), written out as literals.
const MARIA = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d'; // Мария Иванова, Кантора А, workspace_owner (task table)
const PETAR = '0193a2c4-6001-7a1b-8c9d-0e1f2a3b4c01'; // Петър Димитров, Кантора А, accountant
const ELENA = '0193a2c4-6002-7a1b-8c9d-0e1f2a3b4c02'; // Елена Стоянова, Кантора Б, workspace_owner
const GEORGI = '0193a2c4-6003-7a1b-8c9d-0e1f2a3b4c03'; // Георги Николов, Кантора Б, accountant
const IVAN = '0193a2c4-6004-7a1b-8c9d-0e1f2a3b4c04'; // Иван Петров, joins Кантора А in К8
const WS_A = '0193a2c4-7001-7a1b-8c9d-0e1f2a3b4c11'; // Кантора А
const WS_B = '0193a2c4-7002-7a1b-8c9d-0e1f2a3b4c12'; // Кантора Б
const M_MARIA = '0193a2c4-8001-7a1b-8c9d-0e1f2a3b4c21';
const M_PETAR = '0193a2c4-8002-7a1b-8c9d-0e1f2a3b4c22';
const M_ELENA = '0193a2c4-8003-7a1b-8c9d-0e1f2a3b4c23';
const M_GEORGI = '0193a2c4-8004-7a1b-8c9d-0e1f2a3b4c24';
const M_IVAN = '0193a2c4-8005-7a1b-8c9d-0e1f2a3b4c25'; // the member К8 adds
const KID = 'invoicely-probe76-key-1';

// ---------------------------------------------------------------------------------------------------------------
// Postgres in Docker, reached by the tests through `docker exec psql` (no new dependency) and by the api through a port.

function docker(args, timeout = 300_000) {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout }).trim();
}

async function startPostgres() {
  const name = `invoicely-inv76-${randomUUID().slice(0, 8)}`;
  docker(['run', '-d', '--rm', '--name', name, '-e', `POSTGRES_PASSWORD=${randomBytes(12).toString('hex')}`, '-p', '127.0.0.1::5432', PG_IMAGE], 600_000);
  const mapped = docker(['port', name, '5432/tcp']).split('\n')[0];
  const port = Number(mapped.slice(mapped.lastIndexOf(':') + 1));
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const r = spawnSync('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], { encoding: 'utf8' });
    if (r.status === 0) return { name, port };
    await sleep(500);
  }
  throw new Error(`Postgres in ${name} did not become ready`);
}

// Runs a psql script as `user` over the local socket; `-q` hides the command tags, `\o /dev/null` hides setup output.
function psql(container, script, user = 'postgres') {
  const r = spawnSync(
    'docker',
    ['exec', '-i', container, 'psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-U', user, '-d', 'postgres'],
    { input: script, encoding: 'utf8', timeout: 60_000 },
  );
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

function psqlOk(container, script, user = 'postgres') {
  const r = psql(container, script, user);
  assert.equal(r.status, 0, `psql as ${user} failed:\n${r.stderr}\nscript:\n${script}`);
  return r.stdout.trim();
}

// The result of `query` as JSON rows, as superuser (bypasses RLS: the test's view of what is really in the database).
function rows(container, query) {
  const out = psqlOk(container, `select coalesce(json_agg(t), '[]'::json) from (${query}) t;`);
  return JSON.parse(out);
}

// A transaction as `role` with the settings of ADR-003 §2 / §19 (set_config(..., true)); returns the rows of `query`.
// `asRole` logs in as app_api (it has LOGIN); other roles are reached by SET ROLE from the superuser.
function txAs(container, { role, settings = {}, statements = '', query }) {
  const login = role === 'app_api' ? 'app_api' : 'postgres';
  const lines = ['begin;', '\\o /dev/null'];
  if (login !== role) lines.push(`set local role ${role};`);
  for (const [k, v] of Object.entries(settings)) lines.push(`select set_config('${k}', '${v}', true);`);
  if (statements) lines.push(statements);
  lines.push('\\o');
  if (query) lines.push(`select coalesce(json_agg(t), '[]'::json) from (${query}) t;`);
  lines.push('commit;');
  const r = psql(container, lines.join('\n'), login);
  return { ...r, rows: r.status === 0 && query ? JSON.parse(r.stdout.trim()) : undefined };
}

// The roles as on staging (Agent notes, 30.11.2026) plus Supabase's anon and authenticated (Agent notes: "ако
// testcontainers не дава ролите на Supabase (anon, authenticated), тестът ги създава сам").
function createRoles(container, ownerPw, apiPw) {
  psqlOk(
    container,
    [
      'create role anon nologin noinherit;',
      'create role authenticated nologin noinherit;',
      `create role app_owner login createrole bypassrls password '${ownerPw}';`,
      'grant create on database postgres to app_owner;',
      `create role app_api login nobypassrls password '${apiPw}';`,
    ].join('\n'),
  );
}

function dbUrl(user, password, port) {
  const u = new URL('postgresql://127.0.0.1/postgres');
  u.port = String(port);
  u.username = user;
  u.password = password;
  return u.href;
}

// ---------------------------------------------------------------------------------------------------------------
// The api, built once and started as the image starts it (ADR-013: `node dist/main.js`).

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

function buildApi() {
  const buildDir = mkdtempSync(join(apiDir, '.e2e-inv76-'));
  execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json', '--outDir', buildDir], {
    cwd: apiDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 300_000,
  });
  assert.ok(existsSync(join(buildDir, 'main.js')), 'the api build has no main.js');
  return buildDir;
}

function cleanEnv(extra) {
  const env = { ...process.env, NO_COLOR: '1' };
  for (const k of ['DATABASE_URL', 'MIGRATIONS_DATABASE_URL', 'PORT', 'SUPABASE_URL']) delete env[k];
  return { ...env, ...extra };
}

function startApi(buildDir, env) {
  const child = spawn('node', [join(buildDir, 'main.js')], { cwd: apiDir, detached: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const proc = { child, out: '', exited: false, code: null };
  child.stdout.on('data', (d) => (proc.out += d));
  child.stderr.on('data', (d) => (proc.out += d));
  child.on('exit', (code) => {
    proc.exited = true;
    proc.code = code;
  });
  return proc;
}

async function waitHealth(proc, url, ms = 180_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline && !proc.exited) {
    try {
      const r = await fetch(`${url}/health`);
      if (r.status === 200) return true;
    } catch {
      // not listening yet
    }
    await sleep(300);
  }
  return false;
}

async function stopApi(proc) {
  if (!proc || proc.exited) return;
  try {
    process.kill(-proc.child.pid, 'SIGTERM');
  } catch {
    return;
  }
  const deadline = Date.now() + 30_000;
  while (!proc.exited && Date.now() < deadline) await sleep(100);
}

function migrationNames() {
  for (const rel of ['packages/db/migrations', 'packages/db/drizzle']) {
    const dir = join(root, rel);
    if (!existsSync(dir)) continue;
    const names = readdirSync(dir).filter((f) => f.endsWith('.sql')).map((f) => f.slice(0, -4)).sort();
    if (names.length > 0) return names;
  }
  return [];
}

const LISTENING = /listen|successfully started|слуша/i;

// ---------------------------------------------------------------------------------------------------------------
// A fake Supabase project for К16: only its JWKS, as in e2e/auth-api.test.mjs (INV-68).

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

function signJwt(payload, privateKey) {
  const head = b64url({ alg: 'ES256', typ: 'JWT', kid: KID });
  const body = b64url(payload);
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `${head}.${body}.${sig.toString('base64url')}`;
}

function supabaseClaims(issuer, sessionId, iat) {
  return {
    iss: issuer,
    sub: MARIA,
    aud: 'authenticated',
    exp: iat + 3600,
    iat,
    email: 'maria@kantora-a.test',
    phone: '',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    role: 'authenticated',
    aal: 'aal1',
    amr: [{ method: 'password', timestamp: iat }],
    session_id: sessionId,
    is_anonymous: false,
  };
}

// ---------------------------------------------------------------------------------------------------------------

describe('INV-76: the closed database on a real Postgres, migrated by the api at start', () => {
  const supabaseKeys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ownerPw = randomBytes(12).toString('hex');
  const apiPw = randomBytes(12).toString('hex');
  let pg;
  let buildDir;
  let jwks;
  let supabaseUrl;
  let apiUrl;
  let env;
  let api;
  let firstStart;

  before(async () => {
    pg = await startPostgres();
    createRoles(pg.name, ownerPw, apiPw);
    buildDir = buildApi();
    jwks = createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/auth/v1/.well-known/jwks.json') {
        const jwk = supabaseKeys.publicKey.export({ format: 'jwk' });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ keys: [{ ...jwk, kid: KID, alg: 'ES256', use: 'sig', key_ops: ['verify'] }] }));
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end('{}');
    });
    await new Promise((res, rej) => {
      jwks.once('error', rej);
      jwks.listen(0, '127.0.0.1', res);
    });
    supabaseUrl = `http://127.0.0.1:${jwks.address().port}`;
    const port = await freePort();
    apiUrl = `http://127.0.0.1:${port}`;
    env = cleanEnv({
      PORT: String(port),
      SUPABASE_URL: supabaseUrl,
      MIGRATIONS_DATABASE_URL: dbUrl('app_owner', ownerPw, pg.port),
      DATABASE_URL: dbUrl('app_api', apiPw, pg.port),
    });
  }, { timeout: 900_000 });

  after(async () => {
    await stopApi(api);
    jwks?.close();
    if (pg) spawnSync('docker', ['rm', '-f', pg.name], { stdio: 'ignore' });
    if (buildDir) rmSync(buildDir, { recursive: true, force: true });
  });

  function requireApi() {
    assert.ok(api && !api.exited, `the api is not running; it printed:\n${(api?.out ?? '').slice(-3000)}`);
  }

  // ----- К11 and К12: the migrations at the start of the api -------------------------------------------------

  test('К11: on the first start the api runs the new migrations as app_owner and logs each before the line that it listens', { timeout: 300_000 }, async () => {
    const names = migrationNames();
    assert.ok(names.length > 0, 'no migration files in packages/db/migrations (or packages/db/drizzle)'); // ADR-003 §23
    api = startApi(buildDir, env);
    const up = await waitHealth(api, apiUrl);
    assert.ok(up, `the api did not start with the two database URLs; it printed:\n${api.out.slice(-4000)}`);
    firstStart = api.out;
    const lines = firstStart.split('\n');
    const listenAt = lines.findIndex((l) => LISTENING.test(l));
    assert.ok(listenAt >= 0, `no line says that the api listens; it printed:\n${firstStart.slice(-4000)}`);
    for (const name of names) {
      const at = lines.findIndex((l) => l.includes(name));
      // К11: "логът изрежда всяка изпълнена миграция преди реда, че api слуша"
      assert.ok(at >= 0 && at < listenAt, `migration ${name} is not in the log before the line that the api listens`);
    }
    // К11: "те минават с ролята app_owner"; ADR-003 §2: app_owner owns the tables, audit_writer owns audit_log.
    const owners = rows(pg.name, "select tablename, tableowner from pg_tables where schemaname = 'app' and tablename in ('users', 'workspaces', 'workspace_members') order by 1");
    assert.deepEqual(owners, [
      { tablename: 'users', tableowner: 'app_owner' },
      { tablename: 'workspace_members', tableowner: 'app_owner' },
      { tablename: 'workspaces', tableowner: 'app_owner' },
    ]);
    const auditOwner = rows(pg.name, "select pg_get_userbyid(c.relowner) as owner from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and c.relname = 'audit_log'");
    assert.deepEqual(auditOwner, [{ owner: 'audit_writer' }]); // task, Ролите: audit_writer "собственик на audit_log"
  });

  test('К12: a second start without new migrations runs nothing again, logs that there are no new migrations and starts', { timeout: 300_000 }, async () => {
    requireApi();
    const objects = "select c.relname, c.oid::bigint as oid from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and c.relkind in ('r', 'p') order by 1";
    const before1 = rows(pg.name, objects);
    await stopApi(api);
    api = startApi(buildDir, env);
    const up = await waitHealth(api, apiUrl);
    assert.ok(up, `the api did not start again; it printed:\n${api.out.slice(-4000)}`);
    // К12: "логът казва, че нови миграции няма"
    assert.match(api.out, /no new migrations|no pending migrations|нови миграции няма|няма нови миграции/i);
    // К12: "нищо не се пуска втори път": every table in app is the same object as before (no drop and create again)
    assert.deepEqual(rows(pg.name, objects), before1);
    const r = await fetch(`${apiUrl}/health`);
    assert.equal(r.status, 200); // К12: "и api тръгва"
  });

  // ----- К1, К2: the tables and the parts of the audit ------------------------------------------------------

  test('К1: after the migrations schema app has users, workspaces, workspace_members and audit_log with the columns of the task', () => {
    requireApi();
    const cols = rows(pg.name, "select table_name, column_name from information_schema.columns where table_schema = 'app' and table_name in ('users', 'workspaces', 'workspace_members', 'audit_log') order by 1, 2");
    const byTable = {};
    for (const { table_name: t, column_name: c } of cols) (byTable[t] ??= []).push(c);
    // К1 "с колоните от таблицата горе"; Какво: "Всеки ред има id, created_at и created_by; редовете, които се
    // редактират, имат и updated_at и version" (ADR-003 §1)
    const rowCols = ['id', 'created_at', 'created_by', 'updated_at', 'version'];
    const expected = {
      users: [...rowCols, 'email', 'full_name'],
      workspaces: [...rowCols, 'name', 'closed_at'],
      workspace_members: [...rowCols, 'workspace_id', 'user_id', 'role', 'all_companies'],
      audit_log: ['id', 'at', 'actor_kind', 'actor_user_id', 'workspace_id', 'company_id', 'table_name', 'row_id', 'action', 'changes', 'event_kind', 'request_id'],
    };
    for (const [table, need] of Object.entries(expected)) {
      assert.ok(byTable[table], `app.${table} does not exist`);
      for (const c of need) assert.ok(byTable[table].includes(c), `app.${table} has no column ${c}`);
    }
  });

  test('К1: after the migrations schema public has no table', () => {
    requireApi();
    // К1: "а в public няма нито една таблица"
    const inPublic = rows(pg.name, "select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')");
    assert.deepEqual(inPublic, []);
  });

  test('К2: audit_log has the parts audit_log_2026_12, audit_log_2027_01, audit_log_2027_02 and audit_log_2027_03', () => {
    requireApi();
    const parts = rows(pg.name, "select c.relname from pg_inherits i join pg_class c on c.oid = i.inhrelid join pg_class p on p.oid = i.inhparent join pg_namespace n on n.oid = p.relnamespace where n.nspname = 'app' and p.relname = 'audit_log' order by 1").map((r) => r.relname);
    const [{ month }] = rows(pg.name, "select to_char(now(), 'YYYY-MM') as month");
    // К2 is a migration run on 05.12.2026. The test cannot move the database clock, so in December 2026 it checks the
    // literal names of К2; in any other month it checks the same rule ("текущият и 3 напред") from the database clock.
    const expected = month === '2026-12'
      ? ['audit_log_2026_12', 'audit_log_2027_01', 'audit_log_2027_02', 'audit_log_2027_03'] // К2
      : rows(pg.name, "select to_char(date_trunc('month', now()) + make_interval(months => g), '\"audit_log_\"YYYY_MM') as n from generate_series(0, 3) g order by 1").map((r) => r.n); // Какво: "текущият и 3 напред"
    for (const name of expected) assert.ok(parts.includes(name), `audit_log has no part ${name}; it has ${parts.join(', ') || 'none'}`);
    const [{ relkind }] = rows(pg.name, "select c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and c.relname = 'audit_log'");
    assert.equal(relkind, 'p'); // Какво: audit_log "на части по месеци"
  });

  // ----- К3: the role check on the migrated empty database --------------------------------------------------

  function roleCheck() {
    const r = spawnSync('pnpm', ['--filter', '@invoicely/db', 'run', 'check:roles'], {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 120_000,
    });
    return { status: r.status, out: `${r.stdout ?? ''}\n${r.stderr ?? ''}` };
  }

  test('К3: the role check on the migrated empty database is green', { timeout: 150_000 }, () => {
    requireApi();
    const r = roleCheck();
    assert.equal(r.status, 0, `the role check is red on the migrated empty database:\n${r.out.slice(-3000)}`); // К3
  });

  // ----- the seed: Кантора А and Кантора Б with two members each (К5) ----------------------------------------

  let seeded = false;
  function seed() {
    if (seeded) return;
    requireApi();
    psqlOk(
      pg.name,
      `
      insert into app.users (id, email, full_name, created_at, created_by, updated_at, version) values
        ('${MARIA}', 'maria@kantora-a.test', 'Мария Иванова', now(), '${MARIA}', now(), 1),
        ('${PETAR}', 'petar@kantora-a.test', 'Петър Димитров', now(), '${PETAR}', now(), 1),
        ('${ELENA}', 'elena@kantora-b.test', 'Елена Стоянова', now(), '${ELENA}', now(), 1),
        ('${GEORGI}', 'georgi@kantora-b.test', 'Георги Николов', now(), '${GEORGI}', now(), 1);
      insert into app.workspaces (id, name, closed_at, created_at, created_by, updated_at, version) values
        ('${WS_A}', 'Кантора А', null, now(), '${MARIA}', now(), 1),
        ('${WS_B}', 'Кантора Б', null, now(), '${ELENA}', now(), 1);
      insert into app.workspace_members (id, workspace_id, user_id, role, all_companies, created_at, created_by, updated_at, version) values
        ('${M_MARIA}', '${WS_A}', '${MARIA}', 'workspace_owner', true, now(), '${MARIA}', now(), 1),
        ('${M_PETAR}', '${WS_A}', '${PETAR}', 'accountant', true, now(), '${MARIA}', now(), 1),
        ('${M_ELENA}', '${WS_B}', '${ELENA}', 'workspace_owner', true, now(), '${ELENA}', now(), 1),
        ('${M_GEORGI}', '${WS_B}', '${GEORGI}', 'accountant', true, now(), '${ELENA}', now(), 1);
      `,
    );
    seeded = true;
  }

  test('К1: a second member with the same workspace_id and user_id is refused (UNIQUE)', () => {
    seed();
    const r = psql(pg.name, `insert into app.workspace_members (id, workspace_id, user_id, role, all_companies, created_at, created_by, updated_at, version)
      values ('0193a2c4-8101-7a1b-8c9d-0e1f2a3b4c31', '${WS_A}', '${MARIA}', 'accountant', true, now(), '${MARIA}', now(), 1);`);
    assert.notEqual(r.status, 0, 'the database accepted a second Мария in Кантора А'); // К1
    assert.match(r.stderr, /23505/); // К1: UNIQUE (workspace_id, user_id): unique_violation
  });

  test('К1: a member with role admin is refused (CHECK: workspace_owner or accountant)', () => {
    seed();
    // Петър is not a member of Кантора Б, so only the role can be wrong.
    const r = psql(pg.name, `insert into app.workspace_members (id, workspace_id, user_id, role, all_companies, created_at, created_by, updated_at, version)
      values ('0193a2c4-8102-7a1b-8c9d-0e1f2a3b4c32', '${WS_B}', '${PETAR}', 'admin', true, now(), '${ELENA}', now(), 1);`);
    assert.notEqual(r.status, 0, 'the database accepted the role admin'); // К1
    assert.match(r.stderr, /23514/); // К1: "член с роля admin базата отказва": check_violation
  });

  // ----- К4–К7: who sees what -------------------------------------------------------------------------------

  for (const role of ['anon', 'authenticated']) {
    test(`К4: ${role} running select * from app.workspaces gets a permission error and no row`, () => {
      seed();
      const r = txAs(pg.name, { role, query: 'select * from app.workspaces' });
      assert.notEqual(r.status, 0, `${role} read app.workspaces`); // К4: "получава грешка за права"
      assert.match(r.stderr, /42501/); // К4: insufficient_privilege
      assert.equal(r.stdout.trim(), ''); // К4: "и нито един ред"
    });
  }

  test('К5: app_api without app.user_id sees no row of users, workspaces or workspace_members', () => {
    seed();
    for (const table of ['users', 'workspaces', 'workspace_members']) {
      const r = txAs(pg.name, { role: 'app_api', query: `select id from app.${table}` });
      assert.equal(r.status, 0, `app_api could not read app.${table}: ${r.stderr}`);
      assert.deepEqual(r.rows, [], `app_api without app.user_id sees rows of app.${table}`); // К5: "не вижда нито един ред"
    }
    // К5: "макар в базата да има Кантора А и Кантора Б с по двама членове"
    assert.equal(rows(pg.name, 'select id from app.workspace_members').length, 4);
  });

  test('К6: app_api with app.user_id of Мария sees Кантора А, its two members and their users, and nothing of Кантора Б', () => {
    seed();
    const as = (query) => {
      const r = txAs(pg.name, { role: 'app_api', settings: { 'app.user_id': MARIA }, query });
      assert.equal(r.status, 0, r.stderr);
      return r.rows;
    };
    // К6: "вижда Кантора А ... Кантора Б ... не вижда"
    assert.deepEqual(as('select id::text, name from app.workspaces order by id'), [{ id: WS_A, name: 'Кантора А' }]);
    // К6: "двамата ѝ членове"
    assert.deepEqual(as('select id::text from app.workspace_members order by id').map((r) => r.id), [M_MARIA, M_PETAR]);
    // К6: "и техните редове в users"
    assert.deepEqual(as('select id::text from app.users order by id').map((r) => r.id), [MARIA, PETAR]);
  });

  const auditStatements = {
    INSERT: "insert into app.audit_log (id, at, actor_kind, table_name, action) values ('0193a2c4-9001-7a1b-8c9d-0e1f2a3b4c41', now(), 'user', 'workspaces', 'insert')",
    UPDATE: "update app.audit_log set request_id = 'r-fake'",
    DELETE: 'delete from app.audit_log',
    SELECT: 'select * from app.audit_log',
  };
  for (const role of ['app_api', 'app_worker']) {
    for (const [op, sql] of Object.entries(auditStatements)) {
      test(`К7: ${role} ${op} on audit_log is refused with a permission error`, () => {
        seed();
        const r = txAs(pg.name, { role, settings: { 'app.user_id': MARIA }, statements: `${sql};` });
        assert.notEqual(r.status, 0, `${role} could ${op} app.audit_log`); // К7: "базата отказва"
        assert.match(r.stderr, /42501/); // К7: "с грешка за права"
      });
    }
  }

  // ----- К8–К10: the audit ----------------------------------------------------------------------------------

  const dbNow = () => psqlOk(pg.name, 'select clock_timestamp()::text;');

  test('К8: app_api adds a member to Кантора А as Мария with request r-1, and audit_log has the insert row', () => {
    seed();
    psqlOk(pg.name, `insert into app.users (id, email, full_name, created_at, created_by, updated_at, version)
      values ('${IVAN}', 'ivan@kantora-a.test', 'Иван Петров', now(), '${IVAN}', now(), 1);`);
    const t0 = dbNow();
    const r = txAs(pg.name, {
      role: 'app_api',
      settings: { 'app.user_id': MARIA, 'app.request_id': 'r-1' }, // К8
      statements: `insert into app.workspace_members (id, workspace_id, user_id, role, all_companies, created_at, created_by, updated_at, version)
        values ('${M_IVAN}', '${WS_A}', '${IVAN}', 'accountant', true, now(), '${MARIA}', now(), 1);`,
    });
    assert.equal(r.status, 0, `app_api could not add a member to Кантора А as Мария: ${r.stderr}`);
    const t1 = dbNow();
    const audit = rows(pg.name, `select actor_kind, actor_user_id::text, workspace_id::text, table_name, row_id::text, action, request_id,
        changes->>'id' as c_id, changes->>'workspace_id' as c_workspace_id, changes->>'user_id' as c_user_id,
        changes->>'role' as c_role, changes->>'all_companies' as c_all_companies,
        (at between '${t0}'::timestamptz and '${t1}'::timestamptz) as at_ok
      from app.audit_log where table_name = 'workspace_members' and row_id::text = '${M_IVAN}'`);
    assert.deepEqual(audit, [{
      actor_kind: 'user', // К8
      actor_user_id: MARIA, // К8 "actor_user_id Мария"
      workspace_id: WS_A, // К8 "workspace_id Кантора А"
      table_name: 'workspace_members', // К8
      row_id: M_IVAN, // К8 "row_id новия член"
      action: 'insert', // К8
      request_id: 'r-1', // К8
      c_id: M_IVAN, // К8 "changes новия ред"
      c_workspace_id: WS_A,
      c_user_id: IVAN,
      c_role: 'accountant',
      c_all_companies: 'true',
      at_ok: true, // К8 "at момента на записа"
    }]);
  });

  test('К9: changing role from accountant to workspace_owner gives an update row whose changes are only {"role": ["accountant", "workspace_owner"]}', () => {
    seed();
    const r = txAs(pg.name, {
      role: 'app_api',
      settings: { 'app.user_id': MARIA, 'app.request_id': 'r-2' },
      statements: `update app.workspace_members set role = 'workspace_owner' where id = '${M_PETAR}';`,
    });
    assert.equal(r.status, 0, `app_api could not change the role of Петър: ${r.stderr}`);
    const audit = rows(pg.name, `select action, changes from app.audit_log where table_name = 'workspace_members' and row_id::text = '${M_PETAR}' and action <> 'insert'`);
    assert.deepEqual(audit, [{ action: 'update', changes: { role: ['accountant', 'workspace_owner'] } }]); // К9
  });

  test('К10: app.audit_event(\'login\', ...) adds one row with action event and event_kind login, and changes no other row', () => {
    seed();
    const snapshot = () => ({
      audit: Object.fromEntries(rows(pg.name, 'select id::text, md5(a::text) as h from app.audit_log a').map((r) => [r.id, r.h])),
      data: rows(pg.name, "select 'users' as t, md5(string_agg(u::text, ',' order by u.id)) as h from app.users u union all select 'workspaces', md5(string_agg(w::text, ',' order by w.id)) from app.workspaces w union all select 'workspace_members', md5(string_agg(m::text, ',' order by m.id)) from app.workspace_members m"),
    });
    const before1 = snapshot();
    const r = txAs(pg.name, {
      role: 'app_api',
      settings: { 'app.user_id': PETAR, 'app.request_id': 'r-3' },
      statements: `select app.audit_event('login', '{"source": "К10"}'::jsonb);`,
    });
    assert.equal(r.status, 0, `app_api could not call app.audit_event: ${r.stderr}`);
    const after1 = snapshot();
    const added = Object.keys(after1.audit).filter((id) => !(id in before1.audit));
    assert.equal(added.length, 1, 'app.audit_event did not add exactly one row'); // К10 "в одита има ред"
    for (const [id, h] of Object.entries(before1.audit)) assert.equal(after1.audit[id], h, `audit row ${id} changed`); // К10 "друг ред не се променя"
    assert.deepEqual(after1.data, before1.data); // К10 "друг ред не се променя"
    const [row] = rows(pg.name, `select action, event_kind from app.audit_log where id::text = '${added[0]}'`);
    assert.deepEqual(row, { action: 'event', event_kind: 'login' }); // К10
  });

  // ----- К16: the login in the audit ------------------------------------------------------------------------

  test('К16: the first request of a new session adds one login row; more requests, a token refresh and two parallel first requests do not add more; a new session adds one', { timeout: 120_000 }, async () => {
    seed();
    requireApi();
    const issuer = `${supabaseUrl}/auth/v1`;
    const now = () => Math.floor(Date.now() / 1000);
    const me = (token) => fetch(`${apiUrl}/api/v1/me`, { headers: { Authorization: `Bearer ${token}` } });
    const logins = () => rows(pg.name, `select id::text, at::text from app.audit_log where action = 'event' and event_kind = 'login' and actor_user_id::text = '${MARIA}' order by at`);
    const start = logins().length;

    // Мария logs in: session 1, the first request with the new token.
    const s1 = randomUUID();
    const t0 = dbNow();
    const first = await me(signJwt(supabaseClaims(issuer, s1, now()), supabaseKeys.privateKey));
    assert.equal(first.status, 200, `GET /api/v1/me: ${await first.clone().text()}`);
    const t1 = dbNow();
    let after1 = logins();
    assert.equal(after1.length, start + 1, 'the first request of a new session did not add exactly one login row'); // К16 "един ред"
    const [{ ok }] = rows(pg.name, `select ('${after1.at(-1).at}'::timestamptz between '${t0}'::timestamptz and '${t1}'::timestamptz) as ok`);
    assert.equal(ok, true); // К16 "at момента на заявката"

    // Following requests and a refreshed token of the same session (same session_id, new iat and exp).
    await me(signJwt(supabaseClaims(issuer, s1, now()), supabaseKeys.privateKey));
    await sleep(1100);
    const refreshed = await me(signJwt(supabaseClaims(issuer, s1, now()), supabaseKeys.privateKey));
    assert.equal(refreshed.status, 200);
    assert.equal(logins().length, start + 1); // К16 "Следващите заявки и опресняването на токена ... не добавят ред"

    // Session 2: two parallel first requests.
    const s2Token = signJwt(supabaseClaims(issuer, randomUUID(), now()), supabaseKeys.privateKey);
    const [a, b] = await Promise.all([me(s2Token), me(s2Token)]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(logins().length, start + 2); // К16 "две паралелни първи заявки дават един ред"

    // Session 3: a new login.
    const s3 = await me(signJwt(supabaseClaims(issuer, randomUUID(), now()), supabaseKeys.privateKey));
    assert.equal(s3.status, 200);
    assert.equal(logins().length, start + 3); // К16 "Нов вход (нова сесия) дава нов ред"
  });

  // ----- К3: each violation makes the role check red, naming it and its table -------------------------------

  const violations = [
    {
      what: 'a table in app without FORCE RLS',
      add: 'alter table app.workspace_members no force row level security;',
      undo: 'alter table app.workspace_members force row level security;',
      names: [/workspace_members/, /force/i],
    },
    {
      what: 'a table without a policy',
      add: 'create table app.probe_notes (id uuid primary key); alter table app.probe_notes owner to app_owner; alter table app.probe_notes enable row level security; alter table app.probe_notes force row level security;',
      undo: 'drop table app.probe_notes;',
      names: [/probe_notes/, /polic/i],
    },
    {
      what: 'a policy true',
      add: 'create policy probe_open on app.workspaces for select to app_api using (true);',
      undo: 'drop policy probe_open on app.workspaces;',
      names: [/workspaces/, /true|probe_open/i],
    },
    {
      what: 'a right of anon in app',
      add: 'grant select on app.workspaces to anon;',
      undo: 'revoke select on app.workspaces from anon;',
      names: [/workspaces/, /anon/],
    },
    {
      what: 'a right of authenticated in app',
      add: 'grant insert on app.users to authenticated;',
      undo: 'revoke insert on app.users from authenticated;',
      names: [/users/, /authenticated/],
    },
    {
      what: 'a role other than app_owner that bypasses RLS',
      add: 'create role probe_bypass nologin bypassrls; grant usage on schema app to probe_bypass; grant select on app.workspaces to probe_bypass;',
      undo: 'revoke select on app.workspaces from probe_bypass; revoke usage on schema app from probe_bypass; drop role probe_bypass;',
      names: [/probe_bypass/, /bypass/i],
    },
    {
      what: 'a role other than app_owner that owns a table',
      add: 'create role probe_owner nologin; alter table app.users owner to probe_owner;',
      undo: 'alter table app.users owner to app_owner; drop owned by probe_owner; drop role probe_owner;',
      names: [/probe_owner/, /users/],
    },
    {
      what: 'app_api with a right to write in audit_log',
      add: 'grant insert on app.audit_log to app_api;',
      undo: 'revoke insert on app.audit_log from app_api;',
      names: [/app_api/, /audit_log/],
    },
    {
      what: 'app_worker with a right to delete in audit_log',
      add: 'grant delete on app.audit_log to app_worker;',
      undo: 'revoke delete on app.audit_log from app_worker;',
      names: [/app_worker/, /audit_log/],
    },
    {
      what: 'a table in public',
      add: 'create table public.probe_notes (id int);',
      undo: 'drop table public.probe_notes;',
      names: [/probe_notes/, /public/],
    },
  ];

  for (const v of violations) {
    test(`К3: the role check is red for ${v.what} and names it and its table`, { timeout: 150_000 }, () => {
      requireApi();
      psqlOk(pg.name, v.add);
      let r;
      try {
        r = roleCheck();
      } finally {
        psqlOk(pg.name, v.undo);
      }
      assert.notEqual(r.status, 0, `the role check is green with ${v.what}`); // К3 "става червена за всяко"
      // К3 "и казва кое е нарушението и в коя таблица"
      for (const re of v.names) assert.match(r.out, re, `the role check does not name ${re} for ${v.what}:\n${r.out.slice(-2000)}`);
    });
  }

  test('К3: after each violation is undone the role check is green again', { timeout: 150_000 }, () => {
    requireApi();
    const r = roleCheck();
    assert.equal(r.status, 0, `the role check stays red:\n${r.out.slice(-3000)}`); // К3
  });

  // ----- К14: GET /health/ready -----------------------------------------------------------------------------

  test('К14: GET /health/ready is 200 while the database answers', async () => {
    requireApi();
    const r = await fetch(`${apiUrl}/health/ready`);
    assert.equal(r.status, 200); // К14 "Когато базата отговаря, тогава GET /health/ready връща 200"
  });

  test('К14: GET /health/ready is 503 when the database is stopped', { timeout: 120_000 }, async () => {
    requireApi();
    docker(['stop', pg.name], 60_000);
    let status;
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline) {
      try {
        status = (await fetch(`${apiUrl}/health/ready`, { signal: AbortSignal.timeout(20_000) })).status;
      } catch {
        status = undefined;
      }
      if (status === 503) break;
      await sleep(1000);
    }
    assert.equal(status, 503); // К14 "когато не отговаря (спряна база ...), връща 503"
  });
});
