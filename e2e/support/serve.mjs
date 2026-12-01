// The servers the node:test files start for themselves (vite preview of a build, the api, Storybook, vite dev) and the
// port each listens on. A port is never chosen from the kernel's ephemeral range and given to a server that listens on
// it seconds or minutes later: in between any other process of the run can take it (CI 01.12.2026: „Port 39509 is
// already in use“, run 46721562562; the api of the E2E stack with EADDRINUSE on 32775, run 46714456648). Two ways:
// - a server that takes a free port of its own and prints it starts on port 0 and its address is read from what it
//   prints: `vite preview` (servePreview);
// - a server that cannot gets freePort, the function of the E2E stack: a port below the ephemeral range, where neither
//   the kernel's bind to port 0 nor Docker's published ports land. The api prints no port it listens on;
//   `storybook dev` refuses port 0; `vite` (dev) takes port 0 as its default 5173.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { URL, fileURLToPath } from 'node:url';

const { fetch } = globalThis;
export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const webDir = join(root, 'apps/web');
export const QUIET = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', CI: 'true' };

export { freePort } from '../../tools/e2e/stack.mjs';

export function stop(child) {
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    // already gone
  }
}

// Starts a long-running `pnpm` command and waits until `url` answers. `url` is the address, or a function that finds it
// in what the command has printed so far (null until it is there), for a server that takes a free port of its own.
// Returns the process and the address that answered.
export async function serve(args, cwd, url) {
  const log = { text: '' };
  const child = spawn('pnpm', args, { cwd, detached: true, env: QUIET, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => (log.text += d));
  child.stderr.on('data', (d) => (log.text += d));
  const deadline = Date.now() + 120_000;
  let address = null;
  let up = false;
  while (Date.now() < deadline && child.exitCode === null && !up) {
    address = typeof url === 'function' ? url(log.text) : url;
    try {
      up = address !== null && (await fetch(address)).ok;
    } catch {
      // not listening yet
    }
    if (!up) await sleep(300);
  }
  if (!up) stop(child);
  assert.ok(up, `\`pnpm ${args.join(' ')}\` did not answer on ${address ?? 'an address of its output'}; it printed:\n${log.text.slice(-3000)}`);
  return { child, url: address };
}

// The address `vite preview` prints when it listens („Local: http://127.0.0.1:<port>/“).
const PREVIEW_ADDRESS = /http:\/\/127\.0\.0\.1:\d+/;

// Serves the build in `outDir` with `vite preview` of apps/web on a free port it takes itself, and waits until `path`
// answers. Returns the process and the address of the server (`http://127.0.0.1:<port>`).
export async function servePreview(outDir, path = '/') {
  const { child, url } = await serve(
    ['exec', 'vite', 'preview', '--outDir', outDir, '--host', '127.0.0.1', '--port', '0', '--strictPort'],
    webDir,
    (printed) => {
      const address = PREVIEW_ADDRESS.exec(printed)?.[0];
      return address === undefined ? null : `${address}${path}`;
    },
  );
  return { child, base: new URL(url).origin };
}
