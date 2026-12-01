// INV-98: the api and the web say which commit is deployed.
// К1: "Когато api върви с RENDER_GIT_COMMIT=abc1234, тогава GET /health връща 200 и {"status":"ok","commit":"abc1234"}."
// К2: "Когато RENDER_GIT_COMMIT липсва, тогава GET /health връща {"status":"ok","commit":"unknown"}."
// К3: "Когато web се build-не с RENDER_GIT_COMMIT=abc1234, тогава в apps/web/dist/version.json е {"commit":"abc1234"}.
//      Без променливата е {"commit":"unknown"}."
// К4: "Когато SPA-то отвори /version.json, тогава получава JSON-а, а не index.html."
// К5: "Когато GET /health се вика без вход, тогава връща 200, както и сега. healthCheckPath на Render не се чупи."
// Staging steps 1 and 2 (К1, К3, К4 on Render) are at the end; they run only when STAGING_EXPECTED_COMMIT is set.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - the api reads RENDER_GIT_COMMIT from its environment when it runs (`node dist/main.js`, ADR-013);
// - the web writes version.json into the output folder of `vite build` (dist/ by default, so apps/web/dist/version.json
//   from the build script). The test builds into temp folders with `--outDir`, as e2e/login.test.mjs does, so it never
//   races the other e2e files that build apps/web/dist; a plugin that emits the file into Vite's output does both.
// - /version.json is served by `vite preview`, which, like Render's rewrite `/*` → `/index.html`, returns index.html
//   only for paths without a file.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

// render.yaml is parsed with js-yaml (a root devDependency), loaded lazily as in e2e/staging.test.mjs.
async function parseYaml(text) {
  const mod = await import('js-yaml');
  return (mod.load ?? mod.default.load)(text);
}

const { fetch, AbortSignal } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = join(root, 'apps/api');
const webDir = join(root, 'apps/web');

const COMMIT = 'abc1234'; // К1, К3: "RENDER_GIT_COMMIT=abc1234"
const UNKNOWN = 'unknown'; // К2, К3: "unknown"

// The environment without RENDER_GIT_COMMIT (К2, К3 "Без променливата"), whatever the machine running the test has.
function envWithoutCommit(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.RENDER_GIT_COMMIT;
  return env;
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

function killGroup(child) {
  if (!child) return;
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    // already gone
  }
}

// INV-76 К13: the api stops without MIGRATIONS_DATABASE_URL and DATABASE_URL and migrates at start, so the api gets a
// real Postgres in Docker with the roles as on staging (same helper as e2e/auth-api.test.mjs).
function docker(args, timeout = 600_000) {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout }).trim();
}

async function startPostgres() {
  const name = `invoicely-db-${randomUUID().slice(0, 8)}`;
  docker(['run', '-d', '--rm', '--name', name, '-e', `POSTGRES_PASSWORD=${randomBytes(12).toString('hex')}`, '-p', '127.0.0.1::5432', 'postgres:17-alpine']);
  const mapped = docker(['port', name, '5432/tcp']).split('\n')[0];
  const port = Number(mapped.slice(mapped.lastIndexOf(':') + 1));
  const ownerPw = randomBytes(12).toString('hex');
  const apiPw = randomBytes(12).toString('hex');
  const deadline = Date.now() + 90_000;
  while (spawnSync('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']).status !== 0) {
    if (Date.now() > deadline) throw new Error(`Postgres in ${name} did not become ready`);
    await sleep(500);
  }
  const roles = [
    'create role anon nologin noinherit;',
    'create role authenticated nologin noinherit;',
    `create role app_owner login createrole bypassrls password '${ownerPw}';`,
    'grant create on database postgres to app_owner;',
    `create role app_api login nobypassrls password '${apiPw}';`,
  ].join('\n');
  const r = spawnSync('docker', ['exec', '-i', name, 'psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'], { input: roles, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`could not create the roles: ${r.stderr}`);
  const url = (user, password) => {
    const u = new URL('postgresql://127.0.0.1/postgres');
    u.port = String(port);
    u.username = user;
    u.password = password;
    return u.href;
  };
  return {
    env: { MIGRATIONS_DATABASE_URL: url('app_owner', ownerPw), DATABASE_URL: url('app_api', apiPw) },
    stop: () => spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' }),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// К1, К2, К5: GET /health of the api started as the image starts it, with and without RENDER_GIT_COMMIT.

describe('К1, К2, К5: GET /health says which commit the api runs', () => {
  let db;
  let buildDir;
  let jwks;
  let supabaseUrl;
  const apis = {};

  // A fake Supabase project (JWKS only), so the login check of common/auth is on as on staging and /health is reached
  // without a token (К5).
  async function startJwks() {
    jwks = createServer((req, res) => {
      res.writeHead(req.url === '/auth/v1/.well-known/jwks.json' ? 200 : 404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ keys: [] }));
    });
    await new Promise((res, rej) => {
      jwks.once('error', rej);
      jwks.listen(0, '127.0.0.1', res);
    });
    supabaseUrl = `http://127.0.0.1:${jwks.address().port}`;
  }

  async function startApi(env) {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    let out = '';
    const child = spawn('node', [join(buildDir, 'main.js')], {
      cwd: apiDir,
      detached: true,
      env: { ...env, PORT: String(port), SUPABASE_URL: supabaseUrl, NO_COLOR: '1', ...db.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const deadline = Date.now() + 180_000; // INV-76 К11: the migrations run before the api listens
    while (Date.now() < deadline && child.exitCode === null) {
      try {
        await fetch(`${url}/health`, { signal: AbortSignal.timeout(5000) });
        return { child, url };
      } catch {
        await sleep(300);
      }
    }
    killGroup(child);
    assert.fail(`the api did not start; it printed:\n${out.slice(-3000)}`);
  }

  before(async () => {
    db = await startPostgres();
    await startJwks();
    // Inside apps/api, at the depth of dist, so paths relative to the build (the migrations) resolve as from dist.
    buildDir = mkdtempSync(join(apiDir, '.e2e-inv98-'));
    execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json', '--outDir', buildDir], {
      cwd: apiDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 300_000,
    });
    assert.ok(existsSync(join(buildDir, 'main.js')), 'the api build has no main.js');
    // One after the other on the same database, so the two never run the migrations at the same time.
    apis.withCommit = await startApi({ ...process.env, RENDER_GIT_COMMIT: COMMIT }); // К1
    apis.withoutCommit = await startApi(envWithoutCommit()); // К2
  }, { timeout: 600_000 });

  after(() => {
    killGroup(apis.withCommit?.child);
    killGroup(apis.withoutCommit?.child);
    jwks?.close();
    db?.stop();
    if (buildDir) rmSync(buildDir, { recursive: true, force: true });
  });

  test('К1: with RENDER_GIT_COMMIT=abc1234, GET /health is 200 with {"status":"ok","commit":"abc1234"}', async () => {
    const r = await fetch(`${apis.withCommit.url}/health`);
    assert.equal(r.status, 200); // К1 "GET /health връща 200"
    assert.deepEqual(await r.json(), { status: 'ok', commit: 'abc1234' }); // К1 {"status":"ok","commit":"abc1234"}
  });

  test('К2: without RENDER_GIT_COMMIT, GET /health returns {"status":"ok","commit":"unknown"}', async () => {
    const r = await fetch(`${apis.withoutCommit.url}/health`);
    assert.equal(r.status, 200); // К5 "връща 200, както и сега"
    assert.deepEqual(await r.json(), { status: 'ok', commit: 'unknown' }); // К2 {"status":"ok","commit":"unknown"}
  });

  test('К5: GET /health without a login (no Authorization header) is 200 with the commit', async () => {
    for (const [api, commit] of [[apis.withCommit, COMMIT], [apis.withoutCommit, UNKNOWN]]) {
      const r = await fetch(`${api.url}/health`, { headers: { Accept: 'application/json' } });
      assert.equal(r.status, 200); // К5 "без вход ... връща 200"
      assert.deepEqual(await r.json(), { status: 'ok', commit }); // К1, К2
    }
  });

  test('К5: GET /health with a token that is not a login is still 200', async () => {
    const r = await fetch(`${apis.withCommit.url}/health`, { headers: { Authorization: 'Bearer ne-e-token' } });
    assert.equal(r.status, 200); // К5 "без вход ... връща 200"
    assert.deepEqual(await r.json(), { status: 'ok', commit: 'abc1234' }); // К1
  });
});

test('К5: Render\'s healthCheckPath of invoicely-api stays /health', async () => {
  const blueprint = await parseYaml(readFileSync(join(root, 'render.yaml'), 'utf8'));
  const api = blueprint.services.find((s) => s.name === 'invoicely-api');
  assert.ok(api, 'render.yaml has no invoicely-api');
  assert.equal(api.healthCheckPath, '/health'); // К5 "healthCheckPath на Render не се чупи"
});

// ---------------------------------------------------------------------------------------------------------------
// К3, К4: version.json in the web build, served as a file and not as the SPA.

function buildWeb(env) {
  const outDir = mkdtempSync(join(tmpdir(), 'invoicely-inv98-web-'));
  execFileSync('pnpm', ['exec', 'vite', 'build', '--outDir', outDir, '--emptyOutDir'], {
    cwd: webDir,
    env: {
      ...env,
      VITE_API_URL: 'https://invoicely-api-probe98.example.bg',
      VITE_SUPABASE_URL: 'https://invoicelyprobe98.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_invoicely_probe98_not_a_real_key',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 300_000,
  });
  assert.ok(existsSync(join(outDir, 'index.html')), 'the web build has no index.html');
  return outDir;
}

describe('К3: the web build has version.json with the commit', () => {
  let withCommit;
  let withoutCommit;

  before(() => {
    withCommit = buildWeb({ ...process.env, RENDER_GIT_COMMIT: COMMIT }); // К3
    withoutCommit = buildWeb(envWithoutCommit()); // К3 "Без променливата"
  }, { timeout: 700_000 });

  after(() => {
    for (const dir of [withCommit, withoutCommit]) if (dir) rmSync(dir, { recursive: true, force: true });
  });

  test('К3: built with RENDER_GIT_COMMIT=abc1234, dist/version.json is {"commit":"abc1234"}', () => {
    const file = join(withCommit, 'version.json');
    assert.ok(existsSync(file), 'the web build has no version.json'); // К3 "в apps/web/dist/version.json"
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { commit: 'abc1234' }); // К3 {"commit":"abc1234"}
  });

  test('К3: built without RENDER_GIT_COMMIT, dist/version.json is {"commit":"unknown"}', () => {
    const file = join(withoutCommit, 'version.json');
    assert.ok(existsSync(file), 'the web build has no version.json'); // К3
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { commit: 'unknown' }); // К3 {"commit":"unknown"}
  });
});

describe('К4: /version.json is served as the JSON, not as the SPA', () => {
  let withCommit;
  let preview;
  let base;
  let out = '';

  before(async () => {
    withCommit = buildWeb({ ...process.env, RENDER_GIT_COMMIT: COMMIT }); // К3, К4
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    preview = spawn('pnpm', ['exec', 'vite', 'preview', '--outDir', withCommit, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
      cwd: webDir,
      detached: true,
      env: { ...process.env, NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    preview.stdout.on('data', (d) => (out += d));
    preview.stderr.on('data', (d) => (out += d));
    const deadline = Date.now() + 60_000;
    let up = false;
    while (Date.now() < deadline && preview.exitCode === null && !up) {
      try {
        up = (await fetch(`${base}/`)).ok;
      } catch {
        await sleep(300);
      }
    }
    assert.ok(up, `vite preview did not serve the web on ${base}; it printed:\n${out.slice(-3000)}`);
  }, { timeout: 700_000 });

  after(() => {
    killGroup(preview);
    if (withCommit) rmSync(withCommit, { recursive: true, force: true });
  });

  test('К4: GET /version.json returns the JSON with the commit, not index.html', async () => {
    const r = await fetch(`${base}/version.json`);
    assert.equal(r.status, 200); // К4 "получава JSON-а"
    assert.match(r.headers.get('content-type') ?? '', /application\/json/); // К4 JSON, not text/html
    const body = await r.text();
    assert.doesNotMatch(body, /<!doctype html|<html/i, 'GET /version.json returned index.html'); // К4 "а не index.html"
    assert.deepEqual(JSON.parse(body), { commit: 'abc1234' }); // К3, К4
  });

  test('К4: a path without a file is still the SPA\'s index.html (the rewrite holds only there)', async () => {
    const r = await fetch(`${base}/c/0193a2c4-7b1e-7c3d-9a40-1f2e3d4c5b6a/documents`);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /<!doctype html|<html/i); // К4 "Пренаписването /* → /index.html ... само за пътища без файл"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// "Как проверявам на staging", steps 1 and 2. The expected commit is the last commit in main, given by whoever runs the
// check (the runner after the deploy, INV-99) as STAGING_EXPECTED_COMMIT; without it the tests skip themselves.

const EXPECTED = process.env.STAGING_EXPECTED_COMMIT ?? '';
const SKIP_STAGING = EXPECTED === '' ? 'STAGING_EXPECTED_COMMIT is not set' : false;
// The addresses of "Как проверявам на staging"; STAGING_API_URL and STAGING_WEB_URL override them.
const STAGING_API = (process.env.STAGING_API_URL ?? 'https://invoicely-api-maco.onrender.com').replace(/\/$/, '');
const STAGING_WEB = (process.env.STAGING_WEB_URL ?? 'https://invoicely-web.onrender.com').replace(/\/$/, '');
// The api on Render's free plan sleeps and its first answer takes about a minute (README "Staging").
const STAGING_WAIT = 120_000;

test('staging step 1 (К1): the staging api /health shows the last commit in main', { skip: SKIP_STAGING, timeout: STAGING_WAIT + 10_000 }, async () => {
  const r = await fetch(`${STAGING_API}/health`, { signal: AbortSignal.timeout(STAGING_WAIT) });
  assert.equal(r.status, 200); // К1, К5
  assert.deepEqual(await r.json(), { status: 'ok', commit: EXPECTED }); // staging step 1 "commit с последния commit в main"
});

test('staging step 2 (К3, К4): the staging web /version.json shows the same commit', { skip: SKIP_STAGING, timeout: STAGING_WAIT + 10_000 }, async () => {
  const r = await fetch(`${STAGING_WEB}/version.json`, { signal: AbortSignal.timeout(STAGING_WAIT) });
  assert.equal(r.status, 200); // К4
  assert.deepEqual(await r.json(), { commit: EXPECTED }); // staging step 2 "същия commit"
});
