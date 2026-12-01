// INV-94 К13, К15: `pnpm e2e:staging`, checked by pointing its four variables at the local stack (К13: "Тестът го
// проверява, като насочи четирите променливи към локалния стек"). STAGING_API_URL points at a small proxy in front of
// the local api that counts the GET /health calls and answers the first two with 503, like an api that is waking up.
//
// Contract: `pnpm e2e:staging` starts no stack, wakes the api (GET /health until 200, up to 3 minutes), runs only the
// @smoke tests against STAGING_WEB_URL and STAGING_API_URL, exits 0 only if all pass, writes its files in its own
// folder (not the one of the running `pnpm e2e`), and on failure prints that folder's path at the end of its output.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, request as httpRequest, type Server } from 'node:http';
import { join } from 'node:path';
import process from 'node:process';
import { inflateRawSync } from 'node:zlib';
import { expect, test } from '../support/test';
import { anonKey, apiUrl, isLocal, repoRoot, supabaseUrl, webUrl } from '../support/env';
import type { Kantora } from '../support/kantora';

test.skip(!isLocal, 'local stack only');
test.describe.configure({ mode: 'serial', timeout: 15 * 60_000 });

interface Run {
  code: number | null;
  out: string;
  startedAt: number;
  endedAt: number;
}

function runStaging(env: Record<string, string>): Promise<Run> {
  return runScript('e2e:staging', env);
}

// INV-82: the @smoke scenario S-05 only reads on staging and expects the seed of the test account there (Фирма А ЕООД
// and Фирма Б ООД). So the account gets the same seed here, by the command that seeds staging, pointed at the local
// stack.
async function seedStaging(k: Kantora): Promise<void> {
  const run = await runScript('seed:staging', {
    STAGING_TEST_EMAIL: k.email,
    STAGING_TEST_PASSWORD: k.password,
    STAGING_SUPABASE_URL: supabaseUrl(),
    STAGING_SUPABASE_PUBLISHABLE_KEY: anonKey(),
    STAGING_API_URL: apiUrl(),
  });
  expect(run.code, run.out.slice(-2000)).toBe(0);
  expect(run.out).toContain('„Фирма А ЕООД“ е добавена.');
  expect(run.out).toContain('„Фирма Б ООД“ е добавена.');
}

function runScript(script: string, env: Record<string, string>): Promise<Run> {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (/^(E2E_|STAGING_|PLAYWRIGHT_|TEST_|NODE_TEST_CONTEXT$)/.test(k)) continue;
    clean[k] = v;
  }
  const startedAt = Date.now();
  return new Promise((resolve) => {
    const child = spawn('pnpm', [script], { cwd: repoRoot(), env: { ...clean, NO_COLOR: '1', ...env } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out, startedAt, endedAt: Date.now() }));
  });
}

// A proxy to the local api that answers the first `sleepy` GET /health with 503.
async function proxy(target: string, sleepy: number): Promise<{ url: string; health: () => number; close: () => Promise<void> }> {
  const t = new URL(target);
  let health = 0;
  const server: Server = createServer((req, res) => {
    if (req.method === 'GET' && (req.url ?? '').split('?')[0] === '/health') {
      health += 1;
      if (health <= sleepy) {
        res.writeHead(503).end('waking up');
        return;
      }
    }
    const up = httpRequest(
      { hostname: t.hostname, port: t.port, path: req.url, method: req.method, headers: { ...req.headers, host: t.host } },
      (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      },
    );
    up.on('error', () => res.writeHead(502).end());
    req.pipe(up);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    health: () => health,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

function containerStarts(since: number, until: number): string[] {
  try {
    const out = execFileSync(
      'docker',
      ['events', '--since', String(Math.floor(since / 1000)), '--until', String(Math.ceil(until / 1000) + 1), '--filter', 'type=container', '--filter', 'event=start', '--format', '{{.Actor.Attributes.name}}'],
      { encoding: 'utf8', timeout: 30_000 },
    );
    return out.split('\n').filter(Boolean);
  } catch (e) {
    throw new Error(`docker events failed: ${String(e)}`);
  }
}

// The texts inside a zip (a Playwright trace), read through its central directory.
function zipTexts(buf: Buffer): string[] {
  const out: string[] = [];
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return out;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && buf.readUInt32LE(p) === 0x02014b50; n += 1) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    try {
      out.push((method === 8 ? inflateRawSync(data) : data).toString('utf8'));
    } catch {
      // not a readable entry
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// Every file under the repo written since `since` (node_modules and .git aside), with the text of zip entries.
function filesWrittenSince(since: number): { path: string; texts: string[] }[] {
  const out: { path: string; texts: string[] }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name === '.git') continue;
      const f = join(dir, name);
      let st;
      try {
        st = statSync(f);
      } catch {
        continue;
      }
      if (st.isDirectory()) walk(f);
      else if (st.mtimeMs >= since - 1000 && st.size < 100_000_000) {
        const buf = readFileSync(f);
        const texts = [buf.toString('utf8'), buf.toString('latin1')];
        if (buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50) texts.push(...zipTexts(buf));
        out.push({ path: f, texts });
      }
    }
  };
  walk(repoRoot());
  return out;
}

function leaks(run: Run, k: Kantora): string[] {
  const found: string[] = [];
  for (const secret of [k.email, k.password]) {
    const what = secret === k.email ? 'email' : 'password';
    if (run.out.includes(secret)) found.push(`the output holds the ${what}`);
    for (const f of filesWrittenSince(run.startedAt)) {
      if (f.texts.some((t) => t.includes(secret))) found.push(`${f.path} holds the ${what}`);
    }
  }
  return found;
}

let account: Kantora;

test.beforeAll(async () => {
  expect(existsSync(join(repoRoot(), 'e2e/scenarios/s01-vhod.spec.ts'))).toBe(true);
});

test('К13: with the account in the env, e2e:staging starts no stack, wakes the api, runs only @smoke and exits 0', async ({ kantora }) => {
  account = await kantora({ name: 'Тестова кантора', fullName: 'Елица Тестова', emailLocal: 'elitsa' });
  await seedStaging(account);
  const p = await proxy(apiUrl(), 2);
  try {
    const run = await runStaging({
      STAGING_TEST_EMAIL: account.email,
      STAGING_TEST_PASSWORD: account.password,
      STAGING_WEB_URL: webUrl(),
      STAGING_API_URL: p.url,
    });
    expect(run.code, run.out.slice(-4000)).toBe(0); // К13: "завършва с код 0 само ако всички минат"
    expect(p.health()).toBeGreaterThanOrEqual(3); // К13: "събужда api (GET /health ...)": two 503 then 200
    expect(run.out).toContain('S-01'); // К13: the @smoke scenario ran
    expect(run.out).not.toMatch(/К(1|7|8|9|10|12|13|15):/); // К13: "само сценариите с @smoke": no framework spec
    expect(containerStarts(run.startedAt, run.endedAt)).toEqual([]); // К13: "не вдига локален стек"
    expect(leaks(run, account)).toEqual([]); // К15 on a green run
  } finally {
    await p.close();
  }
});

test('К13, К15: a failing e2e:staging exits non-zero and leaves the email and password in no output, trace or file', async ({ kantora }) => {
  account ??= await kantora({ name: 'Тестова кантора', fullName: 'Елица Тестова', emailLocal: 'elitsa' });
  const p = await proxy(apiUrl(), 0);
  try {
    // A wrong password makes S-01 fail at step 4, after both values were typed: the run writes its failure files.
    const wrong: Kantora = { ...account, password: `${account.password}X` };
    const run = await runStaging({
      STAGING_TEST_EMAIL: wrong.email,
      STAGING_TEST_PASSWORD: wrong.password,
      STAGING_WEB_URL: webUrl(),
      STAGING_API_URL: p.url,
    });
    expect(run.code, run.out.slice(-4000)).not.toBe(0); // К13: "код 0 само ако всички минат"
    expect(run.out).toContain('S-01');
    expect(leaks(run, wrong)).toEqual([]); // К15: "не се появяват в изхода, в trace-а и в записаните файлове"
  } finally {
    await p.close();
  }
});
