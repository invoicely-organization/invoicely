// INV-94 К1: the local stack of `pnpm e2e`, on the machine that runs the tests, started and stopped by the run itself.
// - Supabase: Postgres, Auth (GoTrue) and the mailbox for its letters (Mailpit), each a Docker container of this run,
//   behind one gateway address (servers.mjs), as `supabase start` gives them, without the services the scenarios do
//   not need (studio, storage, realtime, ...);
// - the roles app_owner and app_api with passwords made at each run; the migrations run as the api runs them at start
//   (INV-76 К11);
// - the api and the web, built from the code of the PR and started; the fake VIES (К7);
// - Auth signs the tokens with an ES256 key made at each run, as staging does (asymmetric keys; the api checks them
//   through the JWKS). The keys never go into the repo.
import { spawn } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { createWriteStream, existsSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { Buffer } from 'node:buffer';
import { startFakeVies, startGateway } from './servers.mjs';

const { fetch } = globalThis;

// Pinned images; the versions change here only.
export const IMAGES = {
  postgres: 'postgres:17-alpine',
  auth: 'supabase/gotrue:v2.177.0',
  mail: 'axllent/mailpit:v1.22.3',
};

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const secret = () => randomBytes(18).toString('hex');

// Whether a server can listen on `port` of 127.0.0.1 now.
function canListen(port) {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
  });
}

// A free port for the api and the web of the stack. The stack chooses them at its start but listens on them only after
// the containers and the builds, minutes later, so the port is taken from below the ephemeral range of the system
// (Linux 32768–60999, macOS 49152–65535), where neither the kernel's bind to port 0 nor Docker's published ports
// (`-p 127.0.0.1::5432`, of this stack and of the other test files that run beside it) land in the meantime. A port of
// the ephemeral range was taken that way once (CI, 01.12.2026: the api of the stack failed with EADDRINUSE on 32775).
// e2e/support/serve.mjs gives it to the servers of the node:test files that cannot take a port of their own.
export async function freePort() {
  for (let i = 0; i < 50; i += 1) {
    const port = 20_000 + Math.floor(Math.random() * 12_000);
    if (await canListen(port)) return port;
  }
  throw new Error('no free port between 20000 and 32000');
}

// Runs a command to its end; resolves with its code and output, never rejects.
export function run(cmd, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: options.cwd, env: options.env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('error', (e) => resolve({ code: -1, out: `${out}\n${e.message}` }));
    child.on('close', (code) => resolve({ code: code ?? -1, out }));
    child.stdin.end(options.input ?? '');
  });
}

async function must(what, cmd, args, options) {
  const r = await run(cmd, args, options);
  if (r.code !== 0) throw new Error(`${what} failed (exit ${r.code}):\n${r.out.trim().split('\n').slice(-30).join('\n')}`);
  return r.out;
}

async function waitFor(what, check, timeoutMs, alive = () => true) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!alive()) throw new Error(`${what}: the process stopped`);
    try {
      if (await check()) return;
    } catch {
      // not yet
    }
    await sleep(300);
  }
  throw new Error(`${what}: not ready in ${Math.round(timeoutMs / 1000)} s`);
}

const answers = (url, status = 200) => async () => (await fetch(url)).status === status;

// The ES256 key of Auth and the two API keys of the project (public "anon" and "service_role"), as JWTs signed by it.
function authKeys(issuer) {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const kid = `invoicely-e2e-${randomUUID()}`;
  const jwk = { ...privateKey.export({ format: 'jwk' }), kid, alg: 'ES256', use: 'sig', key_ops: ['sign', 'verify'] };
  const token = (role) => {
    const iat = Math.floor(Date.now() / 1000);
    const head = b64url({ alg: 'ES256', typ: 'JWT', kid });
    const body = b64url({ iss: issuer, role, iat, exp: iat + 24 * 3600 });
    const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: privateKey, dsaEncoding: 'ieee-p1363' });
    return `${head}.${body}.${sig.toString('base64url')}`;
  };
  return { jwks: JSON.stringify([jwk]), anonKey: token('anon'), serviceKey: token('service_role') };
}

async function reply(res, what) {
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase Auth: ${what} gave HTTP ${res.status} ${text.slice(0, 400)}`);
  return JSON.parse(text);
}

// What the scenarios' helpers do first, checked once at start, so that a wrong Auth setting stops the run with Auth's
// own answer instead of failing every scenario: the service key creates a confirmed user (К8), the public key logs it
// in, and the token is signed ES256 by a key in the JWKS the api reads (INV-68). The user is made up and stays only in
// this run's Auth.
async function checkAuth(supabaseUrl, keys) {
  const email = `stack-check.${randomBytes(4).toString('hex')}@invoicely.test`;
  const login = `Stack-${randomBytes(6).toString('hex')}-7`;
  await reply(
    await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { apikey: keys.serviceKey, authorization: `Bearer ${keys.serviceKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: login, email_confirm: true }),
    }),
    'creating a user with the service_role key (POST /admin/users)',
  );
  const session = await reply(
    await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: keys.anonKey, 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: login }),
    }),
    'the password login (POST /token)',
  );
  const head = JSON.parse(Buffer.from(String(session.access_token ?? '').split('.')[0] ?? '', 'base64url').toString('utf8') || '{}');
  if (head.alg !== 'ES256') throw new Error(`Supabase Auth signs the login with ${String(head.alg)}, not ES256 (the api accepts only ES256 and RS256)`);
  const jwks = await reply(await fetch(`${supabaseUrl}/auth/v1/.well-known/jwks.json`), 'the JWKS (GET /.well-known/jwks.json)');
  if (!Array.isArray(jwks.keys) || !jwks.keys.some((k) => k.kid === head.kid)) {
    throw new Error(`Supabase Auth: the key ${String(head.kid)} of the login is not in its JWKS`);
  }
}

async function mappedPort(container, port) {
  const out = await must(`docker port ${container}`, 'docker', ['port', container, `${port}/tcp`]);
  const first = out.trim().split('\n')[0] ?? '';
  return Number(first.slice(first.lastIndexOf(':') + 1));
}

function startProcess(cmd, args, { cwd, env, log }) {
  const stream = createWriteStream(log, { flags: 'a' });
  const child = spawn(cmd, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.pipe(stream, { end: false });
  child.stderr.pipe(stream, { end: false });
  const proc = { child, exited: false, stream };
  child.on('exit', () => (proc.exited = true));
  return proc;
}

async function stopProcess(proc) {
  if (proc === undefined) return;
  if (!proc.exited) {
    try {
      process.kill(-proc.child.pid, 'SIGTERM');
    } catch {
      // already gone
    }
    const deadline = Date.now() + 10_000;
    while (!proc.exited && Date.now() < deadline) await sleep(100);
    if (!proc.exited) {
      try {
        process.kill(-proc.child.pid, 'SIGKILL');
      } catch {
        // already gone
      }
    }
  }
  await new Promise((resolve) => proc.stream.end(resolve));
}

export class Stack {
  constructor({ root, runId, resultsDir, log }) {
    this.root = root;
    this.runId = runId;
    this.resultsDir = resultsDir;
    this.say = log;
    this.prefix = `invoicely-e2e-${runId}`;
    this.network = `${this.prefix}-net`;
    this.containers = [];
    this.dirs = [];
    this.apiLog = join(resultsDir, 'api.log');
    this.webLog = join(resultsDir, 'web.log');
  }

  async docker(args, what) {
    return must(what ?? `docker ${args[0]}`, 'docker', args);
  }

  async container(name, image, args) {
    const full = `${this.prefix}-${name}`;
    this.containers.push(full);
    await this.docker(['run', '-d', '--name', full, '--network', this.network, ...args, image], `starting ${name} (${image})`);
    return full;
  }

  async start() {
    const { root } = this;
    let authTarget;
    this.gateway = await startGateway(() => authTarget);
    this.vies = await startFakeVies(root);
    const [webPort, apiPort] = [await freePort(), await freePort()];
    const webUrl = `http://127.0.0.1:${webPort}`;
    const apiUrl = `http://127.0.0.1:${apiPort}`;
    const supabaseUrl = this.gateway.url;
    const issuer = `${supabaseUrl}/auth/v1`;
    const keys = authKeys(issuer);
    const pw = { postgres: secret(), auth: secret(), owner: secret(), api: secret() };

    // The builds go on while the containers start.
    const apiBuild = join(root, 'apps/api', `.e2e-api-${this.runId}`);
    const webBuild = join(root, 'apps/web', `.e2e-web-${this.runId}`);
    // INV-125: the files of the stack are in a folder on the disk (FILES_DRIVER=local): the stack has no Storage.
    const filesDir = join(root, 'apps/api', `.e2e-files-${this.runId}`);
    this.dirs.push(apiBuild, webBuild, filesDir);
    const builds = Promise.all([
      must('building the api', 'pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json', '--outDir', apiBuild], { cwd: join(root, 'apps/api') }),
      must('building the web', 'pnpm', ['exec', 'vite', 'build', '--outDir', webBuild, '--emptyOutDir'], {
        cwd: join(root, 'apps/web'),
        env: {
          ...process.env,
          VITE_API_URL: apiUrl,
          VITE_SUPABASE_URL: supabaseUrl,
          VITE_SUPABASE_PUBLISHABLE_KEY: keys.anonKey,
          VITE_SUPABASE_ANON_KEY: keys.anonKey,
        },
      }),
    ]);
    builds.catch(() => undefined);

    await Promise.all(Object.values(IMAGES).map((image) => this.docker(['pull', '--quiet', image], `pulling ${image}`)));
    await this.docker(['network', 'create', this.network], 'creating the docker network');
    this.networkCreated = true;

    const db = await this.container('supabase-db', IMAGES.postgres, ['-e', `POSTGRES_PASSWORD=${pw.postgres}`, '-p', '127.0.0.1::5432']);
    const mail = await this.container('supabase-mail', IMAGES.mail, ['-p', '127.0.0.1::8025', '-e', 'MP_SMTP_AUTH_ACCEPT_ANY=1', '-e', 'MP_SMTP_AUTH_ALLOW_INSECURE=1']);
    await waitFor('Postgres', async () => (await run('docker', ['exec', db, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'])).code === 0, 120_000);
    const dbPort = await mappedPort(db, 5432);

    // The roles: Supabase's (anon, authenticated, service_role, the Auth admin and its schema auth) and the api's, as on
    // staging (README "Staging"); app_worker and audit_writer come from the migration.
    const sql = [
      'create role anon nologin noinherit;',
      'create role authenticated nologin noinherit;',
      'create role service_role nologin noinherit bypassrls;',
      'create role dashboard_user nologin;',
      'create role supabase_admin nologin;',
      `create role supabase_auth_admin login superuser password '${pw.auth}';`,
      'create schema auth authorization supabase_auth_admin;',
      'alter role supabase_auth_admin set search_path = auth;',
      `create role app_owner login createrole bypassrls password '${pw.owner}';`,
      'grant create on database postgres to app_owner;',
      `create role app_api login nobypassrls password '${pw.api}';`,
    ].join('\n');
    await must('creating the roles', 'docker', ['exec', '-i', db, 'psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'], { input: sql });

    const mailHttp = `http://127.0.0.1:${await mappedPort(mail, 8025)}`;
    const auth = await this.container('supabase-auth', IMAGES.auth, [
      '-p', '127.0.0.1::9999',
      '-e', 'GOTRUE_API_HOST=0.0.0.0',
      '-e', 'PORT=9999',
      '-e', `API_EXTERNAL_URL=${issuer}`,
      '-e', `GOTRUE_SITE_URL=${webUrl}`,
      '-e', `GOTRUE_URI_ALLOW_LIST=${webUrl}/**`,
      '-e', 'GOTRUE_DB_DRIVER=postgres',
      '-e', 'GOTRUE_DB_NAMESPACE=auth',
      '-e', `GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:${pw.auth}@${db}:5432/postgres?sslmode=disable&search_path=auth`,
      '-e', 'GOTRUE_DISABLE_SIGNUP=false',
      '-e', 'GOTRUE_EXTERNAL_EMAIL_ENABLED=true',
      '-e', 'GOTRUE_EXTERNAL_PHONE_ENABLED=false',
      '-e', 'GOTRUE_MAILER_AUTOCONFIRM=false',
      // The made-up emails are on `.test` (a reserved domain): no MX lookup or blocked-domain check.
      '-e', 'GOTRUE_MAILER_EMAIL_VALIDATION_EXTENDED=false',
      '-e', `GOTRUE_JWT_SECRET=${secret()}${secret()}`,
      '-e', `GOTRUE_JWT_KEYS=${keys.jwks}`,
      '-e', `GOTRUE_JWT_ISSUER=${issuer}`,
      '-e', 'GOTRUE_JWT_EXP=3600',
      '-e', 'GOTRUE_JWT_AUD=authenticated',
      '-e', 'GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated',
      '-e', 'GOTRUE_JWT_ADMIN_ROLES=service_role',
      '-e', `GOTRUE_SMTP_HOST=${mail}`,
      '-e', 'GOTRUE_SMTP_PORT=1025',
      '-e', 'GOTRUE_SMTP_ADMIN_EMAIL=noreply@invoicely.test',
      '-e', 'GOTRUE_SMTP_SENDER_NAME=Invoicely',
      '-e', 'GOTRUE_SMTP_MAX_FREQUENCY=1s',
      '-e', 'GOTRUE_MAILER_URLPATHS_CONFIRMATION=/auth/v1/verify',
      '-e', 'GOTRUE_MAILER_URLPATHS_INVITE=/auth/v1/verify',
      '-e', 'GOTRUE_MAILER_URLPATHS_RECOVERY=/auth/v1/verify',
      '-e', 'GOTRUE_MAILER_URLPATHS_EMAIL_CHANGE=/auth/v1/verify',
      '-e', 'GOTRUE_RATE_LIMIT_EMAIL_SENT=100000',
      '-e', 'GOTRUE_RATE_LIMIT_TOKEN_REFRESH=100000',
      '-e', 'GOTRUE_RATE_LIMIT_VERIFY=100000',
      '-e', 'GOTRUE_RATE_LIMIT_OTP=100000',
      '-e', 'GOTRUE_LOG_LEVEL=info',
    ]);
    authTarget = `http://127.0.0.1:${await mappedPort(auth, 9999)}`;
    await waitFor('Supabase Auth', answers(`${supabaseUrl}/auth/v1/health`), 120_000);
    await waitFor('the mailbox', answers(`${mailHttp}/api/v1/messages`), 60_000);
    await checkAuth(supabaseUrl, keys);

    await builds;

    // The api as it starts on staging, plus the test-stack setting (the clock, К10, К11) and the fake VIES (К7).
    const dbUrl = (user, password) => `postgresql://${user}:${password}@127.0.0.1:${dbPort}/postgres`;
    this.api = startProcess('node', [join(apiBuild, 'main.js')], {
      cwd: join(root, 'apps/api'),
      log: this.apiLog,
      env: {
        ...process.env,
        NO_COLOR: '1',
        PORT: String(apiPort),
        MIGRATIONS_DATABASE_URL: dbUrl('app_owner', pw.owner),
        DATABASE_URL: dbUrl('app_api', pw.api),
        SUPABASE_URL: supabaseUrl,
        WEB_ORIGIN: webUrl,
        VIES_URL: this.vies.url,
        INVOICELY_TEST_STACK: 'true',
        // INV-84: the api takes the background jobs, as on staging (render.yaml). checks.run starts 3 s after a change,
        // not 30 s, so a scenario does not wait at every step; the 30 s (К8) is checked in e2e/jobs-process.test.mjs.
        JOBS_ENABLED: 'true',
        CHECKS_DEBOUNCE_SECONDS: '3',
        // INV-86: a worker asks for jobs every 0.5 s, not 2 s: the scenarios make many companies at once, and each
        // gets its refresh and its checks (JOBS_POLLING_SECONDS; staging and production keep the 2 s of pg-boss).
        JOBS_POLLING_SECONDS: '0.5',
        FILES_DRIVER: 'local',
        FILES_LOCAL_DIR: filesDir,
      },
    });
    this.web = startProcess('pnpm', ['exec', 'vite', 'preview', '--outDir', webBuild, '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'], {
      cwd: join(root, 'apps/web'),
      log: this.webLog,
      env: { ...process.env, NO_COLOR: '1' },
    });
    await waitFor('the api (GET /health/ready)', answers(`${apiUrl}/health/ready`), 180_000, () => !this.api.exited);
    await waitFor('the web', answers(`${webUrl}/`), 60_000, () => !this.web.exited);
    // К10: every scenario starts the browser clock from the api's test clock.
    const clock = await fetch(`${apiUrl}/api/v1/test/clock`);
    if (clock.status !== 200) {
      throw new Error(`the test clock of the api: GET /api/v1/test/clock gave HTTP ${clock.status} ${(await clock.text()).slice(0, 300)}`);
    }

    return {
      E2E_TARGET: 'local',
      E2E_RUN_ID: this.runId,
      E2E_WEB_URL: webUrl,
      E2E_API_URL: apiUrl,
      E2E_SUPABASE_URL: supabaseUrl,
      E2E_SUPABASE_ANON_KEY: keys.anonKey,
      E2E_SUPABASE_SERVICE_ROLE_KEY: keys.serviceKey,
      E2E_DB_URL: dbUrl('postgres', pw.postgres),
      E2E_MAIL_URL: mailHttp,
      E2E_VIES_URL: this.vies.url,
      E2E_FILES_DIR: filesDir,
    };
  }

  // The logs of the containers, for a failed run.
  async saveContainerLogs() {
    for (const name of this.containers) {
      const r = await run('docker', ['logs', '--tail', '500', name]);
      const short = name.slice(this.prefix.length + 1);
      await new Promise((resolve) => {
        const s = createWriteStream(join(this.resultsDir, `${short}.log`));
        s.end(r.out, resolve);
      });
    }
  }

  async stop() {
    await stopProcess(this.api);
    await stopProcess(this.web);
    await this.gateway?.close();
    await this.vies?.close();
    if (this.containers.length > 0) await run('docker', ['rm', '-f', '-v', ...this.containers]);
    if (this.networkCreated) await run('docker', ['network', 'rm', this.network]);
    for (const d of this.dirs) rmSync(d, { recursive: true, force: true });
  }

  apiLogTail(n) {
    if (!existsSync(this.apiLog)) return [];
    return readFileSync(this.apiLog, 'utf8').split('\n').filter((l) => l.trim() !== '').slice(-n);
  }
}
