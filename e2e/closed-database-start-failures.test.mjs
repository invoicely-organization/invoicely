// INV-76 К13: "Когато миграция падне, тогава api не тръгва (процесът спира с код, различен от 0), логът казва коя миграция
// и защо, а GET /health/ready не връща 200. Когато при старта липсва тайна за базата, api спира, а логът назовава
// липсващата променлива."
// ADR-013 "Миграции": a failed migration stops the start; ADR-002 §11: config is checked with zod at start and a missing
// variable stops the process. The variables are exactly MIGRATIONS_DATABASE_URL and DATABASE_URL (Agent notes).
//
// Contract, as in closed-database.test.mjs: the api is built into a temp folder inside apps/api and started with
// `node <build>/main.js`; migrations are packages/db/migrations/<name>.sql (or packages/db/drizzle/); the roles are
// created as on staging (app_owner, app_api, anon, authenticated).
// The failing migration is made without touching the repo: before the first start the test creates schema app with a
// table app.workspaces in it (owned by app_owner), so the migration that creates them fails with "already exists".
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch, AbortSignal } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = join(root, 'apps/api');
const PG_IMAGE = 'postgres:17-alpine';
const LISTENING = /listen|successfully started|слуша/i;

function docker(args, timeout = 300_000) {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout }).trim();
}

async function startPostgres() {
  const name = `invoicely-inv76k13-${randomUUID().slice(0, 8)}`;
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

function psqlOk(container, script) {
  const r = spawnSync('docker', ['exec', '-i', container, 'psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'], {
    input: script,
    encoding: 'utf8',
    timeout: 60_000,
  });
  assert.equal(r.status, 0, `psql failed:\n${r.stderr}`);
  return (r.stdout ?? '').trim();
}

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

function migrationNames() {
  for (const rel of ['packages/db/migrations', 'packages/db/drizzle']) {
    const dir = join(root, rel);
    if (!existsSync(dir)) continue;
    const names = readdirSync(dir).filter((f) => f.endsWith('.sql')).map((f) => f.slice(0, -4)).sort();
    if (names.length > 0) return names;
  }
  return [];
}

// Starts the api and waits until it exits (or 120 s pass); returns its exit code, its log and the /health/ready status
// seen while it ran.
async function runApi(buildDir, extraEnv) {
  const env = { ...process.env, NO_COLOR: '1' };
  for (const k of ['DATABASE_URL', 'MIGRATIONS_DATABASE_URL', 'PORT', 'SUPABASE_URL']) delete env[k];
  const port = await freePort();
  // SUPABASE_URL is set so that only the database decides the outcome.
  Object.assign(env, { PORT: String(port), SUPABASE_URL: 'http://127.0.0.1:9' }, extraEnv);
  const child = spawn('node', [join(buildDir, 'main.js')], { cwd: apiDir, detached: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let code;
  let exited = false;
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  child.on('exit', (c) => {
    exited = true;
    code = c;
  });
  const ready = [];
  const deadline = Date.now() + 120_000;
  while (!exited && Date.now() < deadline) {
    try {
      ready.push((await fetch(`http://127.0.0.1:${port}/health/ready`, { signal: AbortSignal.timeout(5000) })).status);
    } catch {
      // not listening
    }
    await sleep(300);
  }
  if (!exited) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // gone
    }
  }
  return { exited, code, out, ready };
}

describe('К13: the api does not start when a migration fails or a database secret is missing', () => {
  const ownerPw = randomBytes(12).toString('hex');
  const apiPw = randomBytes(12).toString('hex');
  const containers = [];
  let buildDir;

  before(() => {
    buildDir = mkdtempSync(join(apiDir, '.e2e-inv76k13-'));
    execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json', '--outDir', buildDir], {
      cwd: apiDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 300_000,
    });
    assert.ok(existsSync(join(buildDir, 'main.js')), 'the api build has no main.js');
  }, { timeout: 400_000 });

  after(() => {
    for (const name of containers) spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
    if (buildDir) rmSync(buildDir, { recursive: true, force: true });
  });

  async function freshDb() {
    const pg = await startPostgres();
    containers.push(pg.name);
    createRoles(pg.name, ownerPw, apiPw);
    return pg;
  }

  test('К13: when a migration fails the process exits with a non-zero code, the log names the migration and why, and /health/ready is never 200', { timeout: 600_000 }, async () => {
    const names = migrationNames();
    assert.ok(names.length > 0, 'no migration files in packages/db/migrations (or packages/db/drizzle)');
    const pg = await freshDb();
    // The conflict that makes a migration fail.
    psqlOk(pg.name, 'create schema app authorization app_owner; create table app.workspaces (id int); alter table app.workspaces owner to app_owner;');
    const r = await runApi(buildDir, {
      MIGRATIONS_DATABASE_URL: dbUrl('app_owner', ownerPw, pg.port),
      DATABASE_URL: dbUrl('app_api', apiPw, pg.port),
    });
    assert.ok(r.exited, `the api kept running after a failed migration; it printed:\n${r.out.slice(-3000)}`); // К13 "api не тръгва"
    assert.equal(typeof r.code, 'number', 'the api was killed by a signal instead of exiting');
    assert.notEqual(r.code, 0); // К13 "процесът спира с код, различен от 0"
    assert.ok(names.some((n) => r.out.includes(n)), `the log names no migration; it printed:\n${r.out.slice(-3000)}`); // К13 "логът казва коя миграция"
    assert.match(r.out, /already exists|does not exist/); // К13 "и защо": the error of Postgres
    assert.ok(!r.ready.includes(200), 'GET /health/ready returned 200'); // К13 "GET /health/ready не връща 200"
    assert.doesNotMatch(r.out, LISTENING); // К13: the api never listened
  });

  test('К13: without DATABASE_URL the api stops and the log names DATABASE_URL', { timeout: 600_000 }, async () => {
    const pg = await freshDb();
    const r = await runApi(buildDir, { MIGRATIONS_DATABASE_URL: dbUrl('app_owner', ownerPw, pg.port) });
    assert.ok(r.exited, `the api kept running without DATABASE_URL; it printed:\n${r.out.slice(-3000)}`); // К13 "api спира"
    assert.notEqual(r.code, 0); // К13 "api спира"
    // К13 "логът назовава липсващата променлива" (and not only as part of MIGRATIONS_DATABASE_URL)
    assert.match(r.out, /(?<![A-Z_])DATABASE_URL/);
    assert.ok(!r.ready.includes(200), 'GET /health/ready returned 200');
  });

  test('К13: without MIGRATIONS_DATABASE_URL the api stops and the log names MIGRATIONS_DATABASE_URL', { timeout: 600_000 }, async () => {
    const pg = await freshDb();
    const r = await runApi(buildDir, { DATABASE_URL: dbUrl('app_api', apiPw, pg.port) });
    assert.ok(r.exited, `the api kept running without MIGRATIONS_DATABASE_URL; it printed:\n${r.out.slice(-3000)}`); // К13 "api спира"
    assert.notEqual(r.code, 0); // К13 "api спира"
    assert.match(r.out, /MIGRATIONS_DATABASE_URL/); // К13 "логът назовава липсващата променлива"
    assert.ok(!r.ready.includes(200), 'GET /health/ready returned 200');
  });
});
