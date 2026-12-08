// INV-94: `pnpm e2e`. Starts the local stack (stack.mjs), installs Chromium, runs the Playwright scenarios of
// e2e/scenarios/ and the framework checks of e2e/framework/ (playwright.config.ts) and stops the stack.
// - Without Docker: in CI it fails naming Docker; elsewhere (an agent session) the scenarios are skipped (К6).
// - It prints the time of each part: the stack, Chromium, the scenarios (К5).
// - On a failure: the last 50 lines of the api log, and at the very end the git-ignored folder with the trace, the
//   screenshot and the logs of the api and the web (К3, К4).
// E2E_SCENARIOS_DIR=<dir> runs only the specs of <dir> (e2e/framework.test.mjs runs e2e/broken/ that way).
// Arguments go on to `playwright test`: `pnpm e2e e2e/scenarios/s01-vhod.spec.ts` runs that scenario alone.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { IN_CI, installChromium } from './chromium.mjs';
import { Stack } from './stack.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const say = (line) => process.stdout.write(`${line}\n`);
const seconds = (ms) => `${Math.round(ms / 1000)} s`;

function docker() {
  const r = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', timeout: 30_000 });
  if (r.status === 0) return { ok: true };
  const why = `${r.stderr ?? ''}${r.error?.message ?? ''}`.trim().split('\n').filter(Boolean).at(-1) ?? 'docker info failed';
  return { ok: false, why };
}

function playwright(env) {
  return new Promise((resolvePw) => {
    const child = spawn('pnpm', ['exec', 'playwright', 'test', ...process.argv.slice(2)], { cwd: root, env, stdio: 'inherit' });
    child.on('error', () => resolvePw(1));
    child.on('close', (code) => resolvePw(code ?? 1));
  });
}

async function main() {
  const d = docker();
  if (!d.ok) {
    if (IN_CI) {
      say(`E2E: няма Docker (${d.why}). В CI сценариите не се прескачат: локалният стек иска Docker.`);
      return 1;
    }
    say('E2E сценариите са прескочени: няма Docker. Вървят в CI.');
    return 0;
  }

  const runId = `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
  const resultsDir = join(root, 'e2e-results', `run-${runId}`);
  mkdirSync(resultsDir, { recursive: true });
  const stack = new Stack({ root, runId, resultsDir, log: say });
  let stopping;
  const stop = () => (stopping ??= stack.stop());
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      void stop().finally(() => process.exit(130));
    });
  }

  const startedAt = Date.now();
  let code = 0;
  let failure = '';
  try {
    // Chromium first (a no-op when `pnpm e2e:chromium` already put it there): when it fails, no stack is started for
    // nothing (К5, К6).
    say('E2E: инсталирам Chromium…');
    const chromium = await installChromium(join(resultsDir, 'chromium.log'));
    say(`E2E време: Chromium ${seconds(chromium.ms)}`);
    let env = { status: 'skipped' };
    if (!chromium.ok) {
      code = 1;
      failure = 'Chromium не се инсталира';
      say(`E2E: Chromium не се инсталира:\n${chromium.tail}`);
    } else {
      say('E2E: вдигам локалния стек…');
      const stackStart = Date.now();
      env = await stack.start().then(
        (value) => ({ status: 'fulfilled', value }),
        (reason) => ({ status: 'rejected', reason }),
      );
      say(`E2E време: стек ${seconds(Date.now() - stackStart)}`);
    }
    if (env.status === 'rejected') {
      code = 1;
      failure = 'стекът не тръгна';
      say(`E2E: локалният стек не тръгна: ${env.reason instanceof Error ? env.reason.message : String(env.reason)}`);
      await stack.saveContainerLogs();
    }
    if (code === 0 && env.status === 'fulfilled') {
      say('E2E стек:');
      say(`  web: ${env.value.E2E_WEB_URL}`);
      say(`  api: ${env.value.E2E_API_URL}`);
      say(`  Supabase: ${env.value.E2E_SUPABASE_URL}`);
      say(`  поща: ${env.value.E2E_MAIL_URL}`);
      say(`  VIES (подменен): ${env.value.E2E_VIES_URL}`);
      const scenariosStart = Date.now();
      code = await playwright({
        ...process.env,
        ...env.value,
        E2E_RESULTS_DIR: resultsDir,
        E2E_API_LOG: stack.apiLog,
      });
      say(`E2E време: сценарии ${seconds(Date.now() - scenariosStart)}`);
      if (code !== 0) {
        failure = 'сценарий падна';
        await stack.saveContainerLogs();
      }
    }
  } catch (error) {
    code = 1;
    failure = 'грешка в рамката';
    say(`E2E: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  } finally {
    await stop();
  }
  say(`E2E време общо: ${seconds(Date.now() - startedAt)}`);

  if (code === 0) {
    rmSync(resultsDir, { recursive: true, force: true });
    return 0;
  }
  // К3: the end of the api log; the api is stopped, so the file is final.
  const tail = stack.apiLogTail(50);
  if (tail.length > 0) {
    say(`\n── Последните 50 реда от лога на api (${relative(root, stack.apiLog)}) ──`);
    for (const line of tail) say(line);
    say('── край на лога на api ──\n');
  }
  // The reason again, after the api log, so that the end of the output (all CI keeps in view) has it: the failed
  // scenarios with their step and error, or the last lines of Supabase Auth when the stack did not start.
  const failures = join(resultsDir, 'failures.txt');
  if (existsSync(failures)) {
    say('── Паднали сценарии ──');
    say(readFileSync(failures, 'utf8').trimEnd());
  }
  const authLog = join(resultsDir, 'supabase-auth.log');
  if (failure === 'стекът не тръгна' && existsSync(authLog)) {
    say('── Последните 20 реда от лога на Supabase Auth ──');
    say(readFileSync(authLog, 'utf8').trimEnd().split('\n').slice(-20).join('\n'));
  }
  // К4: the folder of the failure files is the last line.
  say(`E2E падна (${failure}). Trace, screenshot и логовете на api и web са в папката:`);
  say(resultsDir);
  return code;
}

process.exitCode = await main();
