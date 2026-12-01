// INV-94 К5, К6: Chromium for Playwright, installed by `pnpm test` (through `pnpm e2e:chromium` and `pnpm e2e`), never
// by CI or by `pnpm install`. A no-op when it is already there. In CI a failure stops the run with the reason.
import { createWriteStream } from 'node:fs';
import { spawn } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const IN_CI = process.env.CI === 'true' || process.env.CI === '1';

// Resolves with { ok, ms, tail }: `tail` is the end of the installer's output, for the reason of a failure.
// `withDeps`: also the system libraries of Chromium (apt-get, root, which the CI machine has). Only `pnpm e2e:chromium`
// asks for them, once per `pnpm test`; `pnpm e2e` installs only the browser (a no-op when it is there).
export function installChromium(logFile, withDeps = false) {
  const args = ['exec', 'playwright', 'install', ...(withDeps ? ['--with-deps'] : []), 'chromium'];
  const startedAt = Date.now();
  return new Promise((resolve) => {
    const child = spawn('pnpm', args, { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    const log = logFile ? createWriteStream(logFile, { flags: 'a' }) : undefined;
    let out = '';
    const take = (d) => {
      out += d;
      log?.write(d);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    const done = (code) => {
      log?.end();
      const tail = out.trim().split('\n').slice(-15).join('\n');
      resolve({ ok: code === 0, ms: Date.now() - startedAt, tail });
    };
    child.on('error', (e) => {
      out += e.message;
      done(-1);
    });
    child.on('close', (code) => done(code ?? -1));
  });
}

// `pnpm e2e:chromium`, before the node:test suite (e2e/login.test.mjs drives Chromium too).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = await installChromium(undefined, IN_CI);
  process.stdout.write(`E2E време: Chromium ${Math.round(r.ms / 1000)} s\n`);
  if (!r.ok) {
    process.stdout.write(`Chromium не се инсталира:\n${r.tail}\n`);
    // Outside CI (an agent session without the network to the browser CDN) the browser tests fail on their own.
    process.exitCode = IN_CI ? 1 : 0;
  }
}
