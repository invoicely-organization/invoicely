// A Postgres in Docker and the built api started by a test itself, for what the local stack of `pnpm e2e` cannot show:
// that stack shares one api and one database, so a test there cannot look at the start of the api, at its connections
// or at the parts of the audit log. Used by e2e/jobs-process.test.mjs (INV-84) and e2e/server-daily.test.mjs (INV-221).
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort } from './serve.mjs';

const { fetch } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const apiDir = join(root, 'apps/api');
const PG_IMAGE = 'postgres:17-alpine';

export const hasDocker = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;

export function docker(args, timeout = 300_000) {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout }).trim();
}

export async function startPostgres(prefix) {
  const name = `invoicely-${prefix}-${randomUUID().slice(0, 8)}`;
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

// A script as the superuser of the container; fails the test when psql does.
export function psqlOk(container, script, db = 'postgres') {
  const r = spawnSync('docker', ['exec', '-i', container, 'psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', db], { input: script, encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, `psql failed:\n${r.stderr}\nscript:\n${script}`);
  return (r.stdout ?? '').trim();
}

// The same, for a script that may fail: { ok, err }.
export function psql(container, script, db = 'postgres') {
  const r = spawnSync('docker', ['exec', '-i', container, 'psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', db], { input: script, encoding: 'utf8', timeout: 60_000 });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: r.stderr ?? '' };
}

export function rows(container, db, query) {
  return JSON.parse(psqlOk(container, `select coalesce(json_agg(t), '[]'::json) from (${query}) t;`, db));
}

export function dbUrl(user, password, port, db) {
  const u = new URL(`postgresql://127.0.0.1/${db}`);
  u.port = String(port);
  u.username = user;
  u.password = password;
  return u.href;
}

export function startApi(buildDir, env) {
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

export async function waitReady(proc, url, ms = 180_000) {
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

export async function stopApi(proc, signal = 'SIGTERM', ms = 30_000) {
  if (!proc || proc.exited) return;
  try {
    process.kill(-proc.child.pid, signal);
  } catch {
    return;
  }
  const deadline = Date.now() + ms;
  while (!proc.exited && Date.now() < deadline) await sleep(100);
}

export async function waitFor(what, fn, ms, step = 1000) {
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

// One Postgres, the roles of the api, the build of the api and a made-up issuer of logins (the JWKS the api checks a
// token against, in place of Supabase Auth). `prefix` names the container, the databases and the key.
export async function ownStack(prefix) {
  const kid = `invoicely-${prefix}-key-1`;
  const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ownerPw = randomBytes(12).toString('hex');
  const apiPw = randomBytes(12).toString('hex');
  const apis = [];
  let dbCount = 0;

  const pg = await startPostgres(prefix);
  psqlOk(pg.name, [
    'create role anon nologin noinherit;',
    'create role authenticated nologin noinherit;',
    `create role app_owner login createrole bypassrls password '${ownerPw}';`,
    'grant create on database postgres to app_owner;',
    `create role app_api login nobypassrls password '${apiPw}';`,
  ].join('\n'));
  const buildDir = mkdtempSync(join(apiDir, `.e2e-${prefix}-`));
  execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json', '--outDir', buildDir], { cwd: apiDir, stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 });
  assert.ok(existsSync(join(buildDir, 'main.js')), 'the api build has no main.js');
  const jwks = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/auth/v1/.well-known/jwks.json') {
      const jwk = keys.publicKey.export({ format: 'jwk' });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ keys: [{ ...jwk, kid, alg: 'ES256', use: 'sig', key_ops: ['verify'] }] }));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' }).end('{}');
  });
  await new Promise((res, rej) => {
    jwks.once('error', rej);
    jwks.listen(0, '127.0.0.1', res);
  });
  const supabaseUrl = `http://127.0.0.1:${jwks.address().port}`;

  const stack = {
    pg,
    // The build of the api, for a test that holds a service of it as another module does (INV-125).
    buildDir,
    // The address of database `db` for the role of the api (DATABASE_URL of an api started on it).
    apiDatabaseUrl: (db) => dbUrl('app_api', apiPw, pg.port, db),
    // The login of a made-up user, as Supabase Auth signs it.
    tokenOf(userId, email, fullName) {
      const iat = Math.floor(Date.now() / 1000);
      const payload = {
        iss: `${supabaseUrl}/auth/v1`, sub: userId, aud: 'authenticated', exp: iat + 7200, iat, email, phone: '',
        app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { full_name: fullName }, role: 'authenticated',
        aal: 'aal1', amr: [{ method: 'password', timestamp: iat }], session_id: randomUUID(), is_anonymous: false,
      };
      const head = b64url({ alg: 'ES256', typ: 'JWT', kid });
      const body = b64url(payload);
      const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' });
      return `${head}.${body}.${sig.toString('base64url')}`;
    },
    // A database of its own for one test (the roles are shared); the api runs its migrations at its start.
    newDatabase() {
      dbCount += 1;
      const db = `${prefix.replace(/[^a-z0-9]/g, '_')}_${dbCount}`;
      psqlOk(pg.name, `create database ${db} owner app_owner;`);
      return db;
    },
    // One api on its own port and database, with `extra` in its environment.
    async startOn(db, extra = {}) {
      const port = await freePort();
      const e = { ...process.env, NO_COLOR: '1' };
      for (const k of ['DATABASE_URL', 'MIGRATIONS_DATABASE_URL', 'PORT', 'SUPABASE_URL', 'JOBS_ENABLED', 'CHECKS_DEBOUNCE_SECONDS', 'INVOICELY_TEST_STACK', 'DATABASE_POOL_MIN', 'FILES_DRIVER', 'FILES_LOCAL_DIR', 'SUPABASE_SECRET_KEY']) delete e[k];
      const env = {
        ...e,
        PORT: String(port),
        SUPABASE_URL: supabaseUrl,
        MIGRATIONS_DATABASE_URL: dbUrl('app_owner', ownerPw, pg.port, db),
        DATABASE_URL: dbUrl('app_api', apiPw, pg.port, db),
        ...extra,
      };
      const api = startApi(buildDir, env);
      api.url = `http://127.0.0.1:${port}`;
      apis.push(api);
      assert.ok(await waitReady(api, api.url), `the api did not start; it printed:\n${api.out.slice(-4000)}`);
      return api;
    },
    async call(api, token, method, path, body) {
      const headers = { authorization: `Bearer ${token}` };
      if (body !== undefined) {
        headers['content-type'] = 'application/json';
        headers['idempotency-key'] = randomUUID();
      }
      const r = await fetch(`${api.url}/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await r.text();
      return { status: r.status, body: text === '' ? null : JSON.parse(text) };
    },
    async stop() {
      await Promise.all(apis.map((api) => stopApi(api, 'SIGKILL')));
      jwks.close();
      spawnSync('docker', ['rm', '-f', pg.name], { stdio: 'ignore' });
      rmSync(buildDir, { recursive: true, force: true });
    },
  };
  // The migrations also create roles of the whole server (app_worker, audit_writer). One api runs them first, so the
  // tests that start at the same time on their own databases do not create them twice.
  try {
    await stopApi(await stack.startOn(stack.newDatabase(), { JOBS_ENABLED: 'false' }));
  } catch (error) {
    await stack.stop();
    throw error;
  }
  return stack;
}
