// INV-94: the E2E framework (Playwright, the scenarios in every PR, the staging command), checked from outside the
// Playwright run. This file: К1 (the order in `pnpm test`, the stack is stopped, no change in .github/), К2 (the shape
// of S-01), К3, К4, К5 (a deliberately broken run), К6, К7 (the blocked address, VIES_URL), К11, К13 (default
// addresses), К14 and К16. In the Playwright run itself (e2e/framework/*.spec.ts): К1 (the stack), К7 (the fake VIES),
// К8, К9, К10, К12, К13 and К15; S-01 (К2) is e2e/scenarios/s01-vhod.spec.ts.
//
// Contract this file assumes (the task gives the behaviour, not these names; say so in the PR if one must differ, and
// the test author decides):
// - root package.json: `test` runs `vitest run`, then `node --test "e2e/**/*.test.mjs"`, then `pnpm e2e`; `e2e` starts
//   the local stack, installs Chromium (`playwright install --with-deps chromium`, a no-op when it is there), runs
//   Playwright and stops the stack; `e2e:staging` runs only the @smoke tests against staging. `@playwright/test` is a
//   root devDependency and playwright.config.ts is at the root.
// - `pnpm e2e` runs e2e/scenarios/ and e2e/framework/ (the stack checks); with E2E_SCENARIOS_DIR=<dir> it runs only
//   <dir> (this file runs e2e/broken/ that way). It gives the scenarios the env of e2e/support/env.ts. Tests tagged
//   @clock run alone, after the others, with one worker.
// - On a failed scenario the output names "S-<nn>, стъпка <n>" (from the test title and the `test.step('<n>. ...')`),
//   the page address, the expected text and, under a heading with "последните 50 реда" (or "last 50 lines") and "api",
//   the last 50 lines of the api log; trace, screenshot and the api and web logs are files in a git-ignored folder whose
//   path is in the last lines of the output.
// - The output has one line per part with its time: the stack ("стек"/"stack"), Chromium, the scenarios
//   ("сценарии"/"scenarios"), e.g. "E2E време: стек 74 s".
// - Docker missing: in CI (`CI=true`) `pnpm e2e` fails naming Docker; elsewhere it prints "E2E сценариите са прескочени:
//   няма Docker. Вървят в CI." and exits 0. Chromium failing to install in CI makes it fail naming Chromium.
// - The api reads the fake VIES address from VIES_URL. Its test-only routes (/api/v1/test/..., the clock first; see
//   e2e/support/clock.ts) exist only when it starts with INVOICELY_TEST_STACK=true, and start at 30.11.2026, 10:00
//   Sofia time.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = join(root, 'apps/api');
const IN_CI = process.env.CI === 'true' || process.env.CI === '1';

const pkg = () => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const read = (rel) => readFileSync(join(root, rel), 'utf8');

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

function dockerWorks() {
  const r = spawnSync('docker', ['info'], { encoding: 'utf8', timeout: 20_000 });
  return r.status === 0;
}
const HAVE_DOCKER = dockerWorks();
// К6: in CI nothing is skipped; elsewhere (an agent session) the runs that need Docker are skipped.
const NEEDS_DOCKER = !HAVE_DOCKER && !IN_CI && 'no Docker outside CI (К6: the E2E runs go in CI)';

// The env for a child `pnpm`: this run's E2E and staging settings removed, so the child decides from what it is given.
function childEnv(extra = {}) {
  const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' };
  delete env.NODE_TEST_CONTEXT;
  for (const k of Object.keys(env)) if (/^(E2E_|STAGING_)/.test(k)) delete env[k];
  for (const [k, v] of Object.entries(extra)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return env;
}

function runPnpm(args, env, timeout) {
  return new Promise((res) => {
    const startedAt = Date.now();
    const child = spawn('pnpm', args, { cwd: root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const timer = setTimeout(() => {
      out += `\n[framework.test] killed after ${timeout} ms\n`;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // gone
      }
    }, timeout);
    child.on('close', (code) => {
      clearTimeout(timer);
      res({ code, out, ms: Date.now() - startedAt });
    });
  });
}

const tail = (s, n = 6000) => s.slice(-n);

// The scripts `pnpm <name>` reaches from a script, and the text of the files they run (with their folder).
function scriptClosure(start) {
  const scripts = pkg().scripts ?? {};
  const seen = new Set();
  const queue = [start];
  const texts = [];
  while (queue.length > 0) {
    const name = queue.shift();
    if (seen.has(name) || scripts[name] === undefined) continue;
    seen.add(name);
    texts.push(scripts[name]);
    for (const m of scripts[name].matchAll(/pnpm\s+(?:run\s+)?([\w:.-]+)/g)) queue.push(m[1]);
  }
  const files = new Set();
  for (const m of texts.join('\n').matchAll(/(?:^|[\s'"=])((?:\.\/)?[\w@./-]+\.(?:mjs|cjs|js|ts|mts|sh))(?=$|[\s'"])/g)) {
    const f = join(root, m[1]);
    if (!existsSync(f) || !statSync(f).isFile()) continue;
    const dir = dirname(f);
    if (dir === root) {
      files.add(f);
      continue;
    }
    const walk = (d) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (n === 'node_modules') continue;
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(mjs|cjs|js|ts|mts|sh|json)$/.test(n)) files.add(p);
      }
    };
    walk(dir);
  }
  return { scripts: [...seen], text: [...texts, ...[...files].map((f) => readFileSync(f, 'utf8'))].join('\n') };
}

// ---------------------------------------------------------------------------------------------------------------
// К1: the order in `pnpm test`, the scripts, the config; no change in .github/.

test('К1: pnpm test runs vitest, then e2e/**/*.test.mjs, then pnpm e2e', () => {
  const script = pkg().scripts?.test ?? '';
  const vitest = script.indexOf('vitest run');
  const nodeTest = script.search(/node --test "e2e\/\*\*\/\*\.test\.mjs"/);
  const e2e = script.search(/pnpm (run )?e2e(?![\w:-])/);
  assert.ok(vitest >= 0, `no "vitest run" in the test script: ${script}`); // К1: "след vitest"
  assert.ok(nodeTest > vitest, `no node --test "e2e/**/*.test.mjs" after vitest: ${script}`); // К1: "и e2e/**/*.test.mjs"
  assert.ok(e2e > nodeTest, `no "pnpm e2e" after the node:test suite: ${script}`); // К1: "тръгват Playwright сценариите"
  assert.doesNotMatch(script.slice(e2e), /\|\||;\s*true|--?pass-?with-?failures/i, 'pnpm test must fail when pnpm e2e fails'); // К3
});

test('К1: package.json has the scripts e2e and e2e:staging, and @playwright/test', () => {
  const p = pkg();
  assert.equal(typeof p.scripts?.e2e, 'string', 'no script "e2e"'); // "Какво правим": pnpm e2e
  assert.equal(typeof p.scripts?.['e2e:staging'], 'string', 'no script "e2e:staging"'); // pnpm e2e:staging
  assert.ok(p.devDependencies?.['@playwright/test'], 'no @playwright/test in the root devDependencies'); // Playwright with Chromium
});

test('К1: playwright.config.ts at the root runs e2e/scenarios/ (and e2e/framework/), Chromium only, retries 0', () => {
  assert.ok(existsSync(join(root, 'playwright.config.ts')), 'no playwright.config.ts at the root'); // Agent notes
  const cfg = read('playwright.config.ts');
  assert.match(cfg, /e2e\/scenarios/); // К1: "сценариите от e2e/scenarios/"
  assert.match(cfg, /e2e\/framework/); // the framework checks run in the same run
  assert.match(cfg, /E2E_SCENARIOS_DIR/); // К3: a broken scenario outside e2e/scenarios/ can be run
  assert.match(cfg, /retries\s*:\s*0/); // Agent notes: "retries: 0 (нестабилен тест е бъг)"
  assert.doesNotMatch(cfg, /firefox|webkit/i); // "Playwright с Chromium"; Agent notes: "само Chromium"
});

function base() {
  for (const ref of ['origin/main', 'main']) {
    try {
      git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
      try {
        return git(['merge-base', ref, 'HEAD']).trim();
      } catch {
        return ref;
      }
    } catch {
      // try the next
    }
  }
  git(['fetch', '--no-tags', '--depth=1', 'origin', 'main']);
  return 'FETCH_HEAD';
}

test('К1: nothing in .github/ changed against main', () => {
  const b = base();
  const tracked = git(['diff', '--name-only', b, '--', '.github']).split('\n').filter(Boolean);
  const untracked = git(['ls-files', '-o', '--exclude-standard', '--', '.github']).split('\n').filter(Boolean);
  assert.deepEqual([...tracked, ...untracked], []); // К1: "В .github/ няма промяна"; Готово е: "В .github/ няма промяна"
});

// ---------------------------------------------------------------------------------------------------------------
// К2: S-01 is in e2e/scenarios/ with @smoke and the numbered steps of the doc (it runs in `pnpm e2e`).

test('К2: S-01 is e2e/scenarios/s01-vhod.spec.ts, titled with its number, tagged @smoke, with steps 1 to 6', () => {
  const f = 'e2e/scenarios/s01-vhod.spec.ts';
  assert.ok(existsSync(join(root, f)));
  const text = read(f);
  assert.match(text, /test\(\s*'S-01 Вход, грешна парола и изход'/); // "името на теста започва с номера"
  assert.match(text, /tag:\s*'@smoke'/); // "сценариите за staging имат етикет @smoke"
  for (let n = 1; n <= 6; n += 1) assert.match(text, new RegExp(`test\\.step\\('${n}\\. `)); // doc S-01 steps 1-6
});

// ---------------------------------------------------------------------------------------------------------------
// К5 (static): Chromium from a script that pnpm test calls; not from CI, not from pnpm install.

test('К5: Chromium is installed by a script that pnpm test reaches, not by an install hook', () => {
  const { text, scripts } = scriptClosure('test');
  assert.ok(scripts.includes('e2e'), `pnpm test does not reach the script e2e (reached: ${scripts.join(', ')})`);
  const e2e = scriptClosure('e2e').text;
  assert.match(e2e, /playwright[\s\S]{0,80}install[\s\S]{0,80}chromium/, 'pnpm e2e does not install Chromium'); // К5
  assert.match(text, /--with-deps/); // Agent notes: "playwright install --with-deps chromium"
  const manifests = ['package.json', ...['apps', 'packages'].flatMap((d) =>
    readdirSync(join(root, d)).map((n) => `${d}/${n}/package.json`).filter((f) => existsSync(join(root, f))))];
  for (const m of manifests) {
    const s = JSON.parse(read(m)).scripts ?? {};
    for (const hook of ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish']) {
      assert.doesNotMatch(s[hook] ?? '', /playwright/, `${m} installs Playwright browsers in "${hook}"`); // К5: "не от pnpm install"
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------
// К3, К4, К5, К7 and the end of К1: one run of `pnpm e2e` with the deliberately broken scenarios of e2e/broken/.

function supabaseContainers() {
  if (!HAVE_DOCKER) return [];
  const r = spawnSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8', timeout: 20_000 });
  return (r.stdout ?? '').split('\n').filter((n) => /supabase/i.test(n));
}

const DUR = /(\d+(?:[.,]\d+)?\s*(?:ms|s|sec|min|m|с|сек|мин)(?![\p{L}\d]))|\b\d+:\d{2}\b/u;

function filesUnder(dir) {
  const out = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(p);
    }
  };
  walk(dir);
  return out;
}

function ignored(abs) {
  return spawnSync('git', ['check-ignore', '-q', abs], { cwd: root }).status === 0;
}

// К4: the folder whose path is in the last lines of the output.
function artifactsFolder(out) {
  const lines = out.split('\n').map((l) => l.trim()).filter(Boolean).slice(-10);
  for (const line of lines.reverse()) {
    for (const tok of line.split(/[\s'"`]+/)) {
      const t = tok.replace(/[:,.;)]+$/, '').replace(/^\(/, '');
      if (!t || !/[/\\]/.test(t)) continue;
      const abs = isAbsolute(t) ? t : resolve(root, t);
      if (abs !== root && existsSync(abs) && statSync(abs).isDirectory()) return abs;
    }
  }
  return undefined;
}

describe('К3, К4, К5, К7: a run with a deliberately broken scenario (e2e/broken/)', { skip: NEEDS_DOCKER }, () => {
  let run;
  let before_;

  before(async () => {
    before_ = supabaseContainers();
    run = await runPnpm(['e2e'], childEnv({ E2E_SCENARIOS_DIR: 'e2e/broken' }), 12 * 60_000);
  }, { timeout: 13 * 60_000 });

  test('К3: pnpm e2e (and so pnpm test) ends with a non-zero code when a scenario fails', () => {
    assert.notEqual(run.code, 0, tail(run.out)); // К3: "pnpm test завършва с код, различен от 0"
    assert.notEqual(run.code, null, tail(run.out));
  });

  test('К3: the output names the scenario and the step: "S-01, стъпка 3"', () => {
    assert.match(run.out, /S-01, стъпка 3/, tail(run.out)); // К3: ("S-01, стъпка 3")
  });

  test('К3: the output names the page address and the expected text', () => {
    assert.match(run.out, /https?:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+\/?(?=\s|$)/m, tail(run.out)); // К3: "адреса на страницата"
    assert.ok(run.out.includes('Нарочно счупена стъпка за К3: такъв текст няма'), tail(run.out)); // К3: "очаквания текст" (e2e/broken/s01-broken.spec.ts)
  });

  test('К3: the output has the last 50 lines of the api log', () => {
    const heading = /(последните\s+50\s+реда[^\n]*api|api[^\n]*последните\s+50\s+реда|last\s+50\s+lines[^\n]*api|api[^\n]*last\s+50\s+lines)/i;
    const m = heading.exec(run.out);
    assert.ok(m, `no heading of the last 50 lines of the api log:\n${tail(run.out)}`); // К3: "последните 50 реда от лога на api"
    const dir = artifactsFolder(run.out);
    assert.ok(dir, 'no folder of the failure files at the end of the output (К4)');
    const apiLog = filesUnder(dir).find((f) => /api/i.test(relative(dir, f)) && /\.(log|txt)$/.test(f));
    assert.ok(apiLog, `no api log in ${dir}`);
    const lines = readFileSync(apiLog, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean).slice(-10);
    const after = run.out.slice(m.index);
    assert.ok(lines.some((l) => after.includes(l)), `none of the last lines of ${apiLog} is in the output after the heading`);
  });

  test('К4: trace, screenshot and the api and web logs are files in a git-ignored folder printed at the end', () => {
    const dir = artifactsFolder(run.out);
    assert.ok(dir, `no folder path in the last lines of the output:\n${tail(run.out, 2000)}`); // К4: "пътят ѝ е отпечатан в края"
    assert.ok(ignored(dir), `${dir} is not in .gitignore`); // К4: "папка, която е в .gitignore"
    const files = filesUnder(dir).map((f) => relative(dir, f));
    assert.ok(files.some((f) => /\.zip$/.test(f) && /trace/i.test(f)), `no trace in ${dir}: ${files.join(', ')}`); // К4: "trace"
    assert.ok(files.some((f) => /\.png$/.test(f)), `no screenshot in ${dir}`); // К4: "screenshot"
    assert.ok(files.some((f) => /api/i.test(f) && /\.(log|txt)$/.test(f)), `no api log in ${dir}`); // К4: "логовете на api"
    assert.ok(files.some((f) => /web/i.test(f) && /\.(log|txt)$/.test(f)), `no web log in ${dir}`); // К4: "и web"
  });

  test('К5: the output shows how long the stack, Chromium and the scenarios took', () => {
    const lines = run.out.split('\n');
    const timed = (word) => lines.some((l) => word.test(l) && DUR.test(l.replace(/S-\d+/g, '')));
    assert.ok(timed(/стек|stack/i), `no time of the stack:\n${tail(run.out)}`); // К5: "стекът"
    assert.ok(timed(/chromium/i), `no time of Chromium:\n${tail(run.out)}`); // К5: "Chromium"
    assert.ok(timed(/сценари|scenario/i), `no time of the scenarios:\n${tail(run.out)}`); // К5: "сценариите"
  });

  test('К7: a browser request outside the local stack is stopped and the scenario fails naming the address', () => {
    // e2e/broken/k7-outside.spec.ts asks for this address and swallows the error itself.
    assert.ok(run.out.includes('https://vies-proba-k7.invalid/rest-api/ms/BG/vat/204567893'), tail(run.out)); // К7: "с този адрес в съобщението"
  });

  test('К1: the run stops the stack it started', () => {
    const left = supabaseContainers().filter((n) => !before_.includes(n));
    assert.deepEqual(left, []); // К1: "локалния стек, който самият прогон вдига и после спира"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К6: without Docker.

function fakeDockerPath() {
  const dir = mkdtempSync(join(tmpdir(), 'invoicely-inv94-nodocker-'));
  const f = join(dir, 'docker');
  writeFileSync(f, '#!/bin/sh\necho "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?" >&2\nexit 1\n');
  chmodSync(f, 0o755);
  return dir;
}

describe('К6: pnpm e2e without Docker', () => {
  let dir;
  before(() => {
    dir = fakeDockerPath();
  });
  after(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });
  const noDocker = (ci) => childEnv({ PATH: `${dir}${delimiter}${process.env.PATH ?? ''}`, DOCKER_HOST: 'unix:///nonexistent/invoicely-inv94/docker.sock', CI: ci });

  test('К6: outside CI without Docker the scenarios are skipped with the message and the run exits 0', { timeout: 300_000 }, async () => {
    const r = await runPnpm(['e2e'], noDocker(undefined), 280_000);
    assert.equal(r.code, 0, tail(r.out)); // К6: "другите тестове вървят": pnpm test goes on green
    assert.ok(r.out.includes('E2E сценариите са прескочени: няма Docker. Вървят в CI.'), tail(r.out)); // К6: the exact message
  });

  test('К6: with CI=true and no Docker pnpm e2e fails and names Docker', { timeout: 300_000 }, async () => {
    const r = await runPnpm(['e2e'], noDocker('true'), 280_000);
    assert.notEqual(r.code, 0, tail(r.out)); // К6: "в CI сценариите никога не се прескачат"
    assert.match(r.out, /docker/i, tail(r.out)); // К6: "пада с причината"
    assert.ok(!r.out.includes('E2E сценариите са прескочени'), 'skipped in CI'); // К6
  });

  test('К6: with CI=true and Chromium failing to install pnpm e2e fails and names Chromium', { skip: !HAVE_DOCKER && 'needs Docker, so that only Chromium is missing', timeout: 13 * 60_000 }, async () => {
    const browsers = mkdtempSync(join(tmpdir(), 'invoicely-inv94-nobrowsers-'));
    try {
      const r = await runPnpm(['e2e'], childEnv({
        CI: 'true',
        PLAYWRIGHT_BROWSERS_PATH: browsers,
        PLAYWRIGHT_DOWNLOAD_HOST: 'http://127.0.0.1:9',
        PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST: 'http://127.0.0.1:9',
      }), 12 * 60_000);
      assert.notEqual(r.code, 0, tail(r.out)); // К6: "Chromium не се инсталира, тогава pnpm test пада"
      assert.match(r.out, /chromium/i, tail(r.out)); // "с причината"
      assert.ok(!r.out.includes('E2E сценариите са прескочени'), 'skipped in CI'); // К6
    } finally {
      rmSync(browsers, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К7 (static): the api of the stack gets the fake VIES address from the env.

test('К7: the stack gives the api the fake VIES address in VIES_URL', () => {
  const { text } = scriptClosure('e2e');
  assert.match(text, /VIES_URL/, 'the code that pnpm e2e runs never sets VIES_URL'); // К7: "адресът ѝ идва от средата"; Agent notes: VIES_URL
  assert.match(text, /e2e\/fixtures\/vies\.json|fixtures[/\\]vies\.json/, 'the fake VIES does not read e2e/fixtures/vies.json'); // К7
});

// ---------------------------------------------------------------------------------------------------------------
// К11: the api without the test-stack setting (as on staging and in production).

const PG_IMAGE = 'postgres:17-alpine';

function docker(args, timeout = 300_000) {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout }).trim();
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

function dbUrl(user, password, port) {
  const u = new URL('postgresql://127.0.0.1/postgres');
  u.port = String(port);
  u.username = user;
  u.password = password;
  return u.href;
}

function startApi(buildDir, env) {
  const child = spawn('node', [join(buildDir, 'main.js')], { cwd: apiDir, detached: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const proc = { child, out: '', exited: false };
  child.stdout.on('data', (d) => (proc.out += d));
  child.stderr.on('data', (d) => (proc.out += d));
  child.on('exit', () => (proc.exited = true));
  return proc;
}

async function stopApi(proc) {
  if (!proc || proc.exited) return;
  try {
    process.kill(-proc.child.pid, 'SIGTERM');
  } catch {
    return;
  }
  const deadline = Date.now() + 30_000;
  while (!proc.exited && Date.now() < deadline) await sleep(100);
}

async function healthy(proc, url) {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline && !proc.exited) {
    try {
      if ((await fetch(`${url}/health`)).status === 200) return true;
    } catch {
      // not yet
    }
    await sleep(300);
  }
  return false;
}

describe('К11: the test-only routes exist only in the test stack', { skip: NEEDS_DOCKER }, () => {
  const ownerPw = randomBytes(12).toString('hex');
  const apiPw = randomBytes(12).toString('hex');
  let pg;
  let buildDir;
  let baseEnv;

  before(async () => {
    const name = `invoicely-inv94-${randomUUID().slice(0, 8)}`;
    docker(['run', '-d', '--rm', '--name', name, '-e', `POSTGRES_PASSWORD=${randomBytes(12).toString('hex')}`, '-p', '127.0.0.1::5432', PG_IMAGE], 600_000);
    const mapped = docker(['port', name, '5432/tcp']).split('\n')[0];
    pg = { name, port: Number(mapped.slice(mapped.lastIndexOf(':') + 1)) };
    const deadline = Date.now() + 90_000;
    while (spawnSync('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']).status !== 0) {
      assert.ok(Date.now() < deadline, 'Postgres did not become ready');
      await sleep(500);
    }
    // The roles as on staging (INV-76 e2e/closed-database.test.mjs).
    const script = [
      'create role anon nologin noinherit;',
      'create role authenticated nologin noinherit;',
      `create role app_owner login createrole bypassrls password '${ownerPw}';`,
      'grant create on database postgres to app_owner;',
      `create role app_api login nobypassrls password '${apiPw}';`,
    ].join('\n');
    const r = spawnSync('docker', ['exec', '-i', name, 'psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'], { input: script, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    buildDir = mkdtempSync(join(apiDir, '.e2e-inv94-'));
    execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json', '--outDir', buildDir], { cwd: apiDir, stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 });
    baseEnv = childEnv({
      MIGRATIONS_DATABASE_URL: dbUrl('app_owner', ownerPw, pg.port),
      DATABASE_URL: dbUrl('app_api', apiPw, pg.port),
      INVOICELY_TEST_STACK: undefined,
      SUPABASE_URL: undefined,
      VIES_URL: undefined,
    });
  }, { timeout: 900_000 });

  after(() => {
    if (pg) spawnSync('docker', ['rm', '-f', pg.name]);
    if (buildDir) rmSync(buildDir, { recursive: true, force: true });
  });

  test('К11: without the setting the clock route answers 404, also when a request asks for the test stack', { timeout: 300_000 }, async () => {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    const proc = startApi(buildDir, { ...baseEnv, PORT: String(port) });
    try {
      assert.ok(await healthy(proc, url), proc.out.slice(-3000));
      assert.equal((await fetch(`${url}/api/v1/test/clock`)).status, 404); // К11: "маршрутите само за тестове ... връщат 404"
      const post = await fetch(`${url}/api/v1/test/clock`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ now: '2026-11-30T08:00:00.000Z' }),
      });
      assert.equal(post.status, 404); // К11: the clock cannot be set
      // К11: "настройката не се включва от заявка"
      for (const [path, headers] of [
        ['/api/v1/test/clock?testStack=true&INVOICELY_TEST_STACK=true', {}],
        ['/api/v1/test/clock', { 'x-invoicely-test-stack': 'true', 'x-test-stack': '1', 'x-e2e': '1' }],
      ]) {
        assert.equal((await fetch(`${url}${path}`, { headers })).status, 404, `${path} ${JSON.stringify(headers)}`);
      }
      const advance = await fetch(`${url}/api/v1/test/clock`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-invoicely-test-stack': 'true' },
        body: JSON.stringify({ advanceMs: 300_000, INVOICELY_TEST_STACK: 'true' }),
      });
      assert.equal(advance.status, 404);
      assert.equal((await fetch(`${url}/api/v1/test/clock`)).status, 404); // still off after those requests
    } finally {
      await stopApi(proc);
    }
  });

  test('К11: with INVOICELY_TEST_STACK=true the same build has the clock route, from 30.11.2026, 10:00 Sofia time', { timeout: 300_000 }, async () => {
    // The control of the test above: the 404 there comes from the setting, not from a missing route.
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    const proc = startApi(buildDir, { ...baseEnv, PORT: String(port), INVOICELY_TEST_STACK: 'true' });
    try {
      assert.ok(await healthy(proc, url), proc.out.slice(-3000));
      const r = await fetch(`${url}/api/v1/test/clock`);
      assert.equal(r.status, 200, await r.clone().text());
      const now = Date.parse((await r.json()).now);
      const start = Date.parse('2026-11-30T08:00:00.000Z'); // К10: "Без зададен час стекът тръгва от 30.11.2026, 10:00"
      assert.ok(now >= start && now < start + 5 * 60_000, `the test clock is at ${new Date(now).toISOString()}`);
    } finally {
      await stopApi(proc);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К13 (static), К14: pnpm e2e:staging.

test('К13: without STAGING_WEB_URL and STAGING_API_URL e2e:staging uses the addresses of README "Staging"', () => {
  const { text } = scriptClosure('e2e:staging');
  // README "Staging": web https://invoicely-web.onrender.com, api https://invoicely-api-maco.onrender.com
  assert.ok(text.includes('https://invoicely-web.onrender.com'), 'e2e:staging has no default web address'); // К13
  assert.ok(text.includes('https://invoicely-api-maco.onrender.com'), 'e2e:staging has no default api address'); // К13
  assert.match(text, /STAGING_WEB_URL/);
  assert.match(text, /STAGING_API_URL/);
  assert.match(text, /@smoke/); // К13: "пуска само сценариите с @smoke"
  assert.match(text, /\/health/); // К13: "събужда api (GET /health ...)"
});

describe('К14: pnpm e2e:staging without the test account', () => {
  let home;
  before(() => {
    home = mkdtempSync(join(tmpdir(), 'invoicely-inv94-home-'));
  });
  after(() => {
    if (home) rmSync(home, { recursive: true, force: true });
  });

  const MESSAGE = 'E2E срещу staging са прескочени: липсват STAGING_TEST_EMAIL и STAGING_TEST_PASSWORD.'; // К14

  for (const [what, extra] of [
    ['both missing', {}],
    ['STAGING_TEST_PASSWORD missing', { STAGING_TEST_EMAIL: 'schetovoditel.k14@kantora-test.test' }],
    ['STAGING_TEST_EMAIL missing', { STAGING_TEST_PASSWORD: 'Zelena-Lipa-k14!7' }],
  ]) {
    test(`К14: ${what}: runs nothing, prints the message and exits 0`, { timeout: 120_000 }, async () => {
      // A HOME of its own, so no ~/.invoicely/staging-test.env of this machine gives the account; Corepack keeps its cache.
      const corepack = process.env.COREPACK_HOME ?? join(homedir(), '.cache', 'node', 'corepack');
      const r = await runPnpm(['e2e:staging'], childEnv({ HOME: home, COREPACK_HOME: corepack, ...extra }), 110_000);
      assert.equal(r.code, 0, tail(r.out)); // К14: "завършва с код 0"
      assert.ok(r.out.includes(MESSAGE), tail(r.out)); // К14: the exact message
      assert.doesNotMatch(r.out, /S-01|Running \d+ tests?|\d+ passed|\d+ failed/, tail(r.out)); // К14: "не пуска нищо"
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// К16: the INV-68 К11 staging login test is now S-01; no second test of the same login in e2e/.

test('К16: e2e/login-staging.test.mjs is gone and no other e2e test logs in on staging with the test account', () => {
  assert.equal(existsSync(join(root, 'e2e/login-staging.test.mjs')), false); // К16: "в e2e/ няма втори тест за същия вход"
  const hits = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      const rel = relative(root, p);
      if (statSync(p).isDirectory()) {
        if (rel !== join('e2e', 'support') && rel !== join('e2e', 'scenarios')) walk(p);
      } else if (/\.(mjs|js|ts)$/.test(n)) {
        if (/env(\.|\[\s*['"])STAGING_TEST_PASSWORD/.test(readFileSync(p, 'utf8'))) hits.push(rel);
      }
    }
  };
  walk(join(root, 'e2e'));
  assert.deepEqual(hits, []); // К16: only S-01 (with e2e/support) reads the test account
  assert.doesNotMatch(read('e2e/login.test.mjs'), /login-staging/); // nothing runs the old staging test any more
});
