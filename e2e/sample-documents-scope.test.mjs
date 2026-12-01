// INV-118 К14: "Когато сравня клона с main, тогава промени има само в apps/api/**, e2e/** и README.md; нова зависимост
// не е добавена. fixtures/etalons/ не е пипан." (К1–К13 are in apps/api/scripts/samples/samples.test.ts.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function branchName() {
  if (process.env.GITHUB_HEAD_REF) return process.env.GITHUB_HEAD_REF;
  try {
    return git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  } catch {
    return '';
  }
}
const ON_INV_118 = /^inv-118\b/i.test(branchName());
const SKIP = !ON_INV_118 && 'compares the INV-118 branch with main';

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

function changedFiles(b) {
  const tracked = git(['diff', '--name-only', '--no-renames', b]).split('\n').filter(Boolean);
  const untracked = git(['ls-files', '-o', '--exclude-standard']).split('\n').filter(Boolean);
  return [...new Set([...tracked, ...untracked])];
}

const ALLOWED = [/^apps\/api\//, /^e2e\//, /^README\.md$/]; // К14

test('К14: against main, the branch changes only apps/api/**, e2e/** and README.md', { skip: SKIP }, () => {
  const outside = changedFiles(base()).filter((f) => !ALLOWED.some((re) => re.test(f)));
  assert.deepEqual(outside, []); // К14
});

test('К14: against main, fixtures/etalons/ is not touched', { skip: SKIP }, () => {
  const touched = changedFiles(base()).filter((f) => f.startsWith('fixtures/etalons/'));
  assert.deepEqual(touched, []); // К14: fixtures/etalons/ не е пипан
});

function dependencies(text) {
  if (text === null) return [];
  const pkg = JSON.parse(text);
  return ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap((k) =>
    Object.keys(pkg[k] ?? {}).map((name) => `${k}:${name}`),
  );
}

test('К14: against main, no package.json gains a dependency and pnpm-lock.yaml is unchanged', { skip: SKIP }, () => {
  const b = base();
  const manifests = git(['ls-files', 'package.json', '**/package.json']).split('\n').filter((f) => f && !f.includes('node_modules'));
  const added = manifests.flatMap((file) => {
    let before = null;
    try {
      before = git(['show', `${b}:${file}`]);
    } catch {
      // a new package.json: everything in it is new
    }
    const old = new Set(dependencies(before));
    return dependencies(readFileSync(join(root, file), 'utf8'))
      .filter((d) => !old.has(d))
      .map((d) => `${file} ${d}`);
  });
  assert.deepEqual(added, []); // К14: нова зависимост не е добавена
  assert.equal(git(['diff', '--name-only', b, '--', 'pnpm-lock.yaml']).trim(), ''); // Agent notes: pnpm-lock.yaml не се пипа
});
