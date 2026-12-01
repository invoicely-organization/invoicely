// INV-94 К13, К14, К15: `pnpm e2e:staging`. Runs only the @smoke scenarios against staging with the test account; it
// starts no local stack.
// - The account: STAGING_TEST_EMAIL and STAGING_TEST_PASSWORD from the environment, else from
//   ~/.invoicely/staging-test.env (on the runner's machine only). Without them nothing runs and the exit is 0 (К14).
// - The addresses: STAGING_WEB_URL and STAGING_API_URL, else those of README "Staging".
// - It wakes the api first (GET /health until 200, up to 3 minutes): the free api sleeps after 15 minutes.
// - The email and the password never reach the output or a file: no trace, no screenshot, no page snapshot (К15).
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch, AbortSignal } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const say = (line) => process.stdout.write(`${line}\n`);

// README "Staging".
const STAGING_WEB_DEFAULT = 'https://invoicely-web.onrender.com';
const STAGING_API_DEFAULT = 'https://invoicely-api-maco.onrender.com';
const WAKE_MS = 3 * 60_000;

const value = (name) => {
  const v = process.env[name]?.trim();
  return v === undefined || v === '' ? undefined : v;
};

// KEY=VALUE lines; the file fills only what the environment does not have.
function readAccountFile() {
  const file = join(homedir(), '.invoicely', 'staging-test.env');
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*(?:export\s+)?(STAGING_[A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

async function wake(apiUrl) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < WAKE_MS) {
    try {
      const res = await fetch(`${apiUrl}/health`, { signal: AbortSignal.timeout(70_000) });
      if (res.status === 200) return Date.now() - startedAt;
    } catch {
      // asleep or starting
    }
    await sleep(2_000);
  }
  return undefined;
}

async function main() {
  const file = readAccountFile();
  const email = value('STAGING_TEST_EMAIL') ?? file.STAGING_TEST_EMAIL;
  const password = value('STAGING_TEST_PASSWORD') ?? file.STAGING_TEST_PASSWORD;
  if (!email || !password) {
    say('E2E срещу staging са прескочени: липсват STAGING_TEST_EMAIL и STAGING_TEST_PASSWORD.');
    return 0;
  }
  const webUrl = (value('STAGING_WEB_URL') ?? file.STAGING_WEB_URL ?? STAGING_WEB_DEFAULT).replace(/\/+$/, '');
  const apiUrl = (value('STAGING_API_URL') ?? file.STAGING_API_URL ?? STAGING_API_DEFAULT).replace(/\/+$/, '');

  say(`E2E срещу staging: web ${webUrl}, api ${apiUrl}`);
  const woke = await wake(apiUrl);
  if (woke === undefined) {
    say(`E2E срещу staging: api не отговори на GET /health за ${WAKE_MS / 60_000} минути.`);
    return 1;
  }
  say(`E2E време: събуждане на api ${Math.round(woke / 1000)} s`);

  const resultsDir = join(root, 'e2e-results', `staging-${Date.now().toString(36)}${randomBytes(2).toString('hex')}`);
  mkdirSync(resultsDir, { recursive: true });
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('E2E_')) delete env[k];
  Object.assign(env, {
    E2E_TARGET: 'staging',
    E2E_WEB_URL: webUrl,
    E2E_API_URL: apiUrl,
    E2E_RESULTS_DIR: resultsDir,
    STAGING_TEST_EMAIL: email,
    STAGING_TEST_PASSWORD: password,
    // No aria snapshot of the page in error-context.md: it holds the values of the fields (К15).
    PLAYWRIGHT_NO_COPY_PROMPT: '1',
  });
  const startedAt = Date.now();
  const code = await new Promise((done) => {
    const child = spawn('pnpm', ['exec', 'playwright', 'test', '--grep', '@smoke'], { cwd: root, env, stdio: 'inherit' });
    child.on('error', () => done(1));
    child.on('close', (c) => done(c ?? 1));
  });
  say(`E2E време: сценарии ${Math.round((Date.now() - startedAt) / 1000)} s`);
  if (code === 0) {
    rmSync(resultsDir, { recursive: true, force: true });
    return 0;
  }
  say('E2E срещу staging падна. Файловете са в папката:');
  say(resultsDir);
  return code;
}

process.exitCode = await main();
