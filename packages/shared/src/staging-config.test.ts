// INV-115 К9 and К10: the secret of Storage in render.yaml and README "Staging", and the paths the branch may change.
// These are repo-level checks, but К10 allows changes only in packages/shared/**, apps/web/src/shared/api/**,
// render.yaml, README.md and apps/web/orval.config.ts, so this file is in packages/shared and not in e2e/.
//
// render.yaml is read as text (no YAML parser has types in packages/shared): the block of the service
// `name: invoicely-api` up to the next service, and in it the entry `- key: SUPABASE_SECRET_KEY` up to the next entry.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const readText = (rel: string) => readFileSync(join(root, rel), 'utf8');

const SECRET = 'SUPABASE_SECRET_KEY'; // "Конфигурация"; Agent notes: the name after VITE_SUPABASE_PUBLISHABLE_KEY

// The lines of the service named `name` in render.yaml, from its `- type:` line to the next service.
function serviceBlock(text: string, name: string): string[] {
  const lines = text.split('\n');
  const starts = lines.flatMap((l, i) => (/^ {2}- type:/.test(l) ? [i] : []));
  for (const [n, start] of starts.entries()) {
    const block = lines.slice(start, starts[n + 1] ?? lines.length);
    if (block.some((l) => new RegExp(`^\\s+name:\\s*${name}\\s*$`).test(l))) return block;
  }
  return [];
}

// The comment lines right above `- key: <key>` and the lines of the entry up to the next entry.
function envEntry(block: string[], key: string): { comment: string[]; entry: string[] } | null {
  const at = block.findIndex((l) => new RegExp(`^\\s*- key:\\s*${key}\\s*$`).test(l));
  if (at === -1) return null;
  const comment: string[] = [];
  for (let i = at - 1; i >= 0 && /^\s*#/.test(block[i] ?? ''); i--) comment.unshift(block[i] ?? '');
  const entry = [block[at] ?? ''];
  for (let i = at + 1; i < block.length; i++) {
    const line = block[i] ?? '';
    if (/^\s*- /.test(line) || /^\s*#/.test(line) || !/^\s{8,}\S/.test(line)) break;
    entry.push(line);
  }
  return { comment, entry };
}

describe('К9: SUPABASE_SECRET_KEY in render.yaml and README', () => {
  test('К9: render.yaml gives invoicely-api SUPABASE_SECRET_KEY with sync: false and no value', () => {
    const api = serviceBlock(readText('render.yaml'), 'invoicely-api');
    expect(api.length, 'render.yaml has no service invoicely-api').toBeGreaterThan(0);
    const found = envEntry(api, SECRET);
    expect(found, `invoicely-api has no ${SECRET} in render.yaml`).not.toBeNull(); // К9
    const entry = found?.entry ?? [];
    expect(entry.some((l) => /^\s+sync:\s*false\s*$/.test(l)), entry.join('\n')).toBe(true); // К9 "sync: false"
    expect(entry.some((l) => /^\s+value:/.test(l)), entry.join('\n')).toBe(false); // К9 "без стойност"
  });

  test('К9: the comment of SUPABASE_SECRET_KEY in render.yaml says it is for Storage', () => {
    const found = envEntry(serviceBlock(readText('render.yaml'), 'invoicely-api'), SECRET);
    expect(found?.comment.join('\n') ?? '').toMatch(/Storage/); // "Конфигурация": "коментар, че е за Storage"
  });

  test('К9: only invoicely-api has SUPABASE_SECRET_KEY: the web never gets the secret key', () => {
    const web = serviceBlock(readText('render.yaml'), 'invoicely-web');
    expect(envEntry(web, SECRET)).toBeNull(); // "Конфигурация": "при invoicely-api"; ADR-002 §13 secrets
  });

  test('К9: README "Staging" names SUPABASE_SECRET_KEY', () => {
    const readme = readText('README.md');
    const start = readme.search(/^## Staging\s*$/m);
    expect(start, 'README has no section "Staging"').not.toBe(-1);
    const rest = readme.slice(start);
    const firstLine = rest.indexOf('\n') + 1;
    const next = rest.slice(firstLine).search(/^#{1,2} /m);
    const section = next === -1 ? rest : rest.slice(0, firstLine + next);
    expect(section).toContain(SECRET); // К9 "същото име е в README, „Staging“"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К10

function git(args: string[]): string | null {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 60_000 });
  return r.status === 0 ? r.stdout.trim() : null;
}

// К10 of INV-115: "промени има само в packages/shared/**, apps/web/src/shared/api/**, render.yaml, README.md и
// apps/web/orval.config.ts". apps/web/orval.config.ts is in К10 by Yoan's decision of 01.12.2026, which extended К10
// (review of PR #23; INV-200 К2).
const ALLOWED = [
  /^packages\/shared\//,
  /^apps\/web\/src\/shared\/api\//,
  /^render\.yaml$/,
  /^README\.md$/,
  /^apps\/web\/orval\.config\.ts$/,
];

// The change of INV-115 is the squash commit of PR #23 on main, "INV-115: Договор: ДДС третирания, мерни единици,
// курсове и файлове (#23)". INV-115 is merged, so its branch no longer exists: comparing the branch of a later task
// with main would check that task's files, not those of INV-115, and fail every later PR. The commit is fixed, so the
// check is the same on every checkout.
const INV_115_COMMIT = 'e216e0ea31dfbc2092b8cac2f1a3932619f89936'; // PR #23, merged into main

// INV-200 К1: the CI job "types, lint and unit tests" checks out one commit (actions/checkout@v4 without fetch-depth: 0),
// so the commit and its parent may be missing. Then the test fetches them from origin; it never skips, and when they
// still cannot be read it fails.
function ensureCommitWithParent(sha: string): boolean {
  const has = () => git(['cat-file', '-e', `${sha}^{commit}`]) !== null && git(['cat-file', '-e', `${sha}^1^{commit}`]) !== null;
  if (has()) return true;
  git(['fetch', '--no-tags', '--depth=2', 'origin', sha]);
  return has();
}

describe('К10: the INV-115 change touches only the contract, render.yaml, README and apps/web/orval.config.ts', () => {
  // INV-202 К1: the review of PR #31 asked to prove that INV_115_COMMIT is the squash commit of INV-115 (PR #23):
  // "test-author добавя в теста проверка, че `git log -1 --format=%s e216e0e…` завършва на `(#23)`". Without it, a
  // wrong SHA that happens to touch only the allowed paths would pass К10 without checking INV-115.
  test(
    'К1 (INV-202): INV_115_COMMIT is the squash commit of INV-115, its subject starts with "INV-115:" and ends with "(#23)"',
    () => {
      expect(ensureCommitWithParent(INV_115_COMMIT), `cannot read commit ${INV_115_COMMIT}, even after git fetch from origin`).toBe(true);
      const subject = git(['log', '-1', '--format=%s', INV_115_COMMIT]) ?? '';
      expect(subject.startsWith('INV-115: '), `subject of ${INV_115_COMMIT}: "${subject}"`).toBe(true); // INV-202 К1: "INV-115: …"
      expect(subject.endsWith('(#23)'), `subject of ${INV_115_COMMIT}: "${subject}"`).toBe(true); // INV-202 К1: "завършва на (#23)"
    },
    120_000,
  );

  test(
    'К10: every file changed by INV-115 is in packages/shared/**, apps/web/src/shared/api/**, render.yaml, README.md or apps/web/orval.config.ts',
    () => {
      // INV-200 К1: no ctx.skip(); a missing commit is a failure, not a pass.
      expect(ensureCommitWithParent(INV_115_COMMIT), `cannot read commit ${INV_115_COMMIT} and its parent, even after git fetch from origin`).toBe(true);
      const changed = (git(['diff', '--name-only', `${INV_115_COMMIT}^1`, INV_115_COMMIT]) ?? '').split('\n').filter((f) => f !== '');
      expect(changed.length, 'git diff of the INV-115 commit returned no files').toBeGreaterThan(0);
      const outside = changed.filter((f) => !ALLOWED.some((re) => re.test(f)));
      expect(outside).toEqual([]); // К10
    },
    120_000,
  );
});
