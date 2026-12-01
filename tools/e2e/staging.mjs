// INV-94 К13, К14, К15: `pnpm e2e:staging`. Runs only the @smoke scenarios against staging with the test account; it
// starts no local stack.
// - The account: STAGING_TEST_EMAIL and STAGING_TEST_PASSWORD from the environment, else from
//   ~/.invoicely/staging-test.env (on the runner's machine only). Without them nothing runs and the exit is 0 (К14).
// - The addresses: STAGING_WEB_URL and STAGING_API_URL, else those of README "Staging".
// - It wakes the api first (GET /health until 200, up to 3 minutes): the free api sleeps after 15 minutes.
// - The email and the password never reach the output or a file: no trace, no screenshot, no page snapshot (К15).
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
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

// К15: the email and the password of the test account never reach the output or a file, whatever Playwright writes
// (a failed locator assertion carries a snapshot of the page, with the values of its fields, into error-context.md).
const HIDDEN = '[скрито]';

function redact(text, secrets) {
  let out = text;
  for (const s of secrets) out = out.split(s).join(HIDDEN);
  return out;
}

// The output of the run, line by line, so that a value split between two chunks is still found.
function redactingStream(target, secrets) {
  let pending = '';
  return {
    write: (chunk) => {
      pending += chunk.toString('utf8');
      const cut = pending.lastIndexOf('\n');
      if (cut < 0) return;
      target.write(redact(pending.slice(0, cut + 1), secrets));
      pending = pending.slice(cut + 1);
    },
    end: () => {
      if (pending !== '') target.write(redact(pending, secrets));
      pending = '';
    },
  };
}

// The files a failed run leaves: a text file is rewritten without the values; any other file (a zip, an image) that
// holds them is deleted.
function scrubFiles(dir, secrets) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const f = join(dir, name);
    const st = statSync(f);
    if (st.isDirectory()) {
      scrubFiles(f, secrets);
      continue;
    }
    const buf = readFileSync(f);
    const holds = secrets.some((s) => buf.includes(Buffer.from(s, 'utf8')) || buf.includes(Buffer.from(s, 'latin1')));
    if (!holds) continue;
    if (/\.(md|txt|json|log|html|ya?ml)$/i.test(name)) writeFileSync(f, redact(buf.toString('utf8'), secrets));
    else rmSync(f, { force: true });
  }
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
    // No snapshot of the page at the close of a failed test (К15); the files are also scrubbed after the run.
    PLAYWRIGHT_NO_COPY_PROMPT: '1',
  });
  const secrets = [email, password];
  const startedAt = Date.now();
  const code = await new Promise((done) => {
    const child = spawn('pnpm', ['exec', 'playwright', 'test', '--grep', '@smoke'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = redactingStream(process.stdout, secrets);
    const err = redactingStream(process.stderr, secrets);
    child.stdout.on('data', out.write);
    child.stderr.on('data', err.write);
    child.on('error', () => done(1));
    child.on('close', (c) => {
      out.end();
      err.end();
      done(c ?? 1);
    });
  });
  say(`E2E време: сценарии ${Math.round((Date.now() - startedAt) / 1000)} s`);
  if (code === 0) {
    rmSync(resultsDir, { recursive: true, force: true });
    return 0;
  }
  scrubFiles(resultsDir, secrets);
  say('E2E срещу staging падна. Файловете са в папката:');
  say(resultsDir);
  return code;
}

process.exitCode = await main();
