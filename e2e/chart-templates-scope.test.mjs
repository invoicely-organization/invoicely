// INV-77 К11: "Когато сравня клона с main, тогава промени има само в packages/db/reference/ и в тестовете; миграция,
// таблица, екран и промени в .github/ няма." К1-К9 are packages/db/chart-templates.test.ts (vitest).
// This compares this task's branch with main, so it runs only on the INV-77 branch (locally, or in CI on its PR, where
// GITHUB_HEAD_REF is the branch); on main and on other branches it skips itself. Same approach as e2e/chart-rename.test.mjs.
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
const SKIP = /^inv-77\b/i.test(branchName()) ? false : 'compares the INV-77 branch with main';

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
function changes() {
  const b = base();
  const tracked = git(['diff', '--name-status', '--no-renames', b])
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('\t'));
  const untracked = git(['ls-files', '-o', '--exclude-standard']).split('\n').filter(Boolean).map((f) => ['A', f]);
  return [...tracked, ...untracked];
}

const IS_TEST = /\.test\.(ts|tsx|mjs)$/; // "в тестовете"
const IS_REFERENCE = /^packages\/db\/reference\//; // К11 "packages/db/reference/"

test('К11: against main, files change only in packages/db/reference/ and in the tests', { skip: SKIP }, () => {
  const hits = changes()
    .map(([, f]) => f)
    .filter((f) => !IS_REFERENCE.test(f) && !IS_TEST.test(f));
  assert.deepEqual(hits, []); // К11 "промени има само в packages/db/reference/ и в тестовете"
});

test('К11: against main, the CSV draft is added in packages/db/reference/', { skip: SKIP }, () => {
  const added = changes().map(([, f]) => f);
  assert.ok(added.includes('packages/db/reference/chart_templates.csv'), 'chart_templates.csv is not in the branch'); // К1, К11
});

test('К11: against main, no migration, table, screen or .github/ change', { skip: SKIP }, () => {
  const files = changes().map(([, f]) => f);
  assert.deepEqual(files.filter((f) => /(^|\/)(migrations?|drizzle)\/|\.sql$/i.test(f)), []); // К11 "миграция ... няма"
  assert.deepEqual(files.filter((f) => /^packages\/db\/src\//.test(f) && !IS_TEST.test(f)), []); // К11 "таблица ... няма"
  assert.deepEqual(files.filter((f) => /^apps\/web\//.test(f) && !IS_TEST.test(f)), []); // К11 "екран ... няма"
  assert.deepEqual(files.filter((f) => f.startsWith('.github/')), []); // К11 "промени в .github/ няма"
});
