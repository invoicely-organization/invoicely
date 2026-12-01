// INV-77 К11: "Когато сравня клона с main, тогава промени има само в packages/db/reference/ и в тестовете; миграция,
// таблица, екран и промени в .github/ няма." К1-К9 are packages/db/chart-templates.test.ts (vitest).
// Agent notes: "Само файлът и тестовете. Миграцията, таблицата и сметкопланът на новата фирма са в отделна задача".
// The tests compare the INV-77 branch with main and are skipped on other branches (after the merge, main is HEAD).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

function branchName() {
  if (process.env.GITHUB_HEAD_REF) return process.env.GITHUB_HEAD_REF;
  try {
    return git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  } catch {
    return '';
  }
}
const ON_INV_77 = /^inv-77\b/i.test(branchName());
const SKIP = !ON_INV_77 && 'compares the INV-77 branch with main';

// The merge base with main when the history has it, else main's tree (a shallow CI checkout of the PR merge commit).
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

// [status, path] for every file changed against the base, the working tree included, plus untracked files.
function changes(b) {
  const tracked = git(['diff', '--name-status', '--no-renames', b])
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('\t'));
  const untracked = git(['ls-files', '-o', '--exclude-standard']).split('\n').filter(Boolean).map((f) => ['A', f]);
  return [...tracked, ...untracked];
}

// "в тестовете": test files anywhere, the test data of packages/db (packages/db/test/, the НАП list for К4), e2e/.
const ALLOWED = [
  /^packages\/db\/reference\//, // К11 "packages/db/reference/"
  /\.test\.(ts|tsx|mjs|js)$/, // К11 "и в тестовете"
  /^packages\/db\/test\//,
  /^e2e\//,
];

test('К11: against main, changes are only in packages/db/reference/ and in the tests', { skip: SKIP }, () => {
  const outside = changes(base())
    .filter(([, f]) => !ALLOWED.some((re) => re.test(f)))
    .map(([s, f]) => `${s} ${f}`);
  assert.deepEqual(outside, []); // К11 "промени има само в packages/db/reference/ и в тестовете"
});

test('К11: against main, packages/db/reference/chart_templates.csv is added', { skip: SKIP }, () => {
  const added = changes(base()).filter(([s, f]) => s !== 'D' && f === 'packages/db/reference/chart_templates.csv');
  assert.equal(added.length, 1, 'packages/db/reference/chart_templates.csv is not in the diff with main'); // К1, К11
});

test('К11: against main, no migration is added or changed', { skip: SKIP }, () => {
  const hits = changes(base()).filter(([s, f]) => s !== 'D' && /(^|\/)(migrations?|drizzle)\/|\.sql$/i.test(f));
  assert.deepEqual(hits, []); // К11 "миграция ... няма"
});

test('К11: against main, no table is declared (no pgTable, no CREATE TABLE)', { skip: SKIP }, () => {
  const b = base();
  const files = changes(b)
    .filter(([s, f]) => s !== 'D' && /\.(ts|mts|js|mjs|sql)$/.test(f) && !/\.test\./.test(f))
    .map(([, f]) => f);
  const hits = [];
  for (const f of files) {
    const diff = git(['diff', '-U0', b, '--', f]);
    for (const line of diff.split('\n')) {
      if (/^\+(?!\+\+)/.test(line) && /\bpgTable\s*\(|\.table\s*\(\s*['"]|create\s+table/i.test(line)) hits.push(`${f}: ${line}`);
    }
  }
  assert.deepEqual(hits, []); // К11 "таблица ... няма"; Извън обхвата "таблицата chart_templates: INV-83"
});

test('К11: against main, no screen changes (nothing in apps/web)', { skip: SKIP }, () => {
  const hits = changes(base()).filter(([, f]) => f.startsWith('apps/web/') && !/\.test\.(ts|tsx)$/.test(f));
  assert.deepEqual(hits, []); // К11 "екран ... няма"
});

test('К11: against main, nothing in .github/ changed', { skip: SKIP }, () => {
  const hits = changes(base()).filter(([, f]) => f.startsWith('.github/'));
  assert.deepEqual(hits, []); // К11 "промени в .github/ няма"; CLAUDE.md ".github/ belongs to Yoan"
});
