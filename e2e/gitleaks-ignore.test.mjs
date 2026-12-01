// INV-189: the secret scan fails on every PR because the fingerprint of the made-up key in
// e2e/contract-foundation.test.mjs points at a branch commit that the squash merge replaced. This file: К1, К2, К3, К5.
// К4 ("secret scan" green on the PR) is the CI job itself and has no test here.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - .gitleaksignore: a comment line starts with '#' (after optional spaces); blank lines are ignored; every other line
//   is one gitleaks fingerprint <commit>:<file>:<rule>:<line> (Agent notes).
// - CLAUDE.md is in English, like the rest of the file. The new rule (Какво правим 2) names the comment `gitleaks:allow`
//   and says it goes on the "same line"; says a fingerprint of a branch commit in `.gitleaksignore` is not used because
//   of the "squash"; and names `*_KEY`, `*_TOKEN` and `*_SECRET`.
// - К5 compares this branch with main. It is a property of this PR only, so it runs only on the branch of INV-189
//   (local branch name or GITHUB_HEAD_REF in CI starting with "inv-189-") and is skipped elsewhere, so it does not fail
//   later PRs that change other files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Task INV-189, Какво правим 1 and К1: the fingerprint of the commit on main (checked in GitHub on 01.12.2026).
const MAIN_COMMIT_LINE = '116588a5456cce185a426cb313ec3125bb93ca9a:e2e/contract-foundation.test.mjs:generic-api-key:46';
// Task INV-189, Защо and К1: the line INV-106 added for its branch commit, which stays.
const BRANCH_COMMIT_LINE = '4be65bcc7e6618cadf8bcb921691d64d8948ccec:e2e/contract-foundation.test.mjs:generic-api-key:46';

function ignoreLines() {
  return readFileSync(join(root, '.gitleaksignore'), 'utf8').split(/\r?\n/).map((l) => l.trim());
}

function fingerprintLines() {
  return ignoreLines().filter((l) => l !== '' && !l.startsWith('#'));
}

test('К1: .gitleaksignore has the exact line for commit 116588a on main and keeps the line for 4be65bc', () => {
  const lines = ignoreLines();
  assert.ok(lines.includes(MAIN_COMMIT_LINE), `К1: missing the line ${MAIN_COMMIT_LINE}`);
  assert.ok(lines.includes(BRANCH_COMMIT_LINE), `К1: the line ${BRANCH_COMMIT_LINE} must stay`);
});

test('К2: every non-comment line of .gitleaksignore is <40 hex commit>:<file>:<rule>:<line>, never a path or rule alone', () => {
  const lines = fingerprintLines();
  assert.ok(lines.length >= 2, 'К2: expected at least the two fingerprints of К1');
  for (const line of lines) {
    const parts = line.split(':');
    assert.equal(parts.length, 4, `К2: "${line}" must have exactly four parts separated by ':'`); // К2
    assert.match(parts[0], /^[0-9a-f]{40}$/, `К2: "${line}" must start with a 40-character hex commit`); // К2
    for (const part of parts) assert.notEqual(part, '', `К2: "${line}" has an empty part`);
  }
});

test('К3: CLAUDE.md says gitleaks:allow on the same line, no branch-commit fingerprint, no *_KEY/*_TOKEN/*_SECRET names', () => {
  const text = readFileSync(join(root, 'CLAUDE.md'), 'utf8');
  // К3, first: the comment `gitleaks:allow` on the same line.
  assert.ok(text.includes('gitleaks:allow'), 'К3: CLAUDE.md must name the comment gitleaks:allow');
  assert.match(text, /same line/i, 'К3: CLAUDE.md must say gitleaks:allow goes on the same line');
  // К3, second: no fingerprint of a branch commit in .gitleaksignore, because the squash makes another commit.
  assert.ok(text.includes('.gitleaksignore'), 'К3: CLAUDE.md must name .gitleaksignore');
  assert.match(text, /squash/i, 'К3: CLAUDE.md must say why: the squash merge makes another commit');
  // К3, third: made-up values in tests are not named *_KEY, *_TOKEN or *_SECRET.
  for (const suffix of ['_KEY', '_TOKEN', '_SECRET']) {
    assert.ok(text.includes(`*${suffix}`), `К3: CLAUDE.md must name *${suffix}`);
  }
});

function git(args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
}

function branchName() {
  if (process.env.GITHUB_HEAD_REF) return process.env.GITHUB_HEAD_REF;
  return git(['rev-parse', '--abbrev-ref', 'HEAD']).out;
}

// The tree to compare with: the merge base with origin/main when the history is there (a local worktree), else the tip
// of main fetched now (the shallow checkout of a PR in CI, where HEAD is the merge of the PR into main).
function baseOfMain() {
  for (const ref of ['origin/main', 'main']) {
    const mb = git(['merge-base', ref, 'HEAD']);
    if (mb.ok && mb.out) return mb.out;
  }
  const fetched = git(['fetch', '--no-tags', '--depth=1', 'origin', 'main']);
  assert.ok(fetched.ok, `К5: cannot fetch main to compare with: ${fetched.err}`);
  return git(['rev-parse', 'FETCH_HEAD']).out;
}

const onThisBranch = /^inv-189-/.test(branchName());

test('К5: the branch differs from main only in .gitleaksignore, CLAUDE.md and the one test file', { skip: onThisBranch ? false : 'К5 is checked only on the branch of INV-189' }, () => {
  const base = baseOfMain();
  const tracked = git(['diff', '--name-only', base]);
  assert.ok(tracked.ok, `К5: git diff failed: ${tracked.err}`);
  const untracked = git(['ls-files', '--others', '--exclude-standard']);
  const changed = [...new Set([...tracked.out.split('\n'), ...untracked.out.split('\n')].filter(Boolean))].sort();
  // К5: changes only in .gitleaksignore, CLAUDE.md and one test file for К1–К3 (this file).
  assert.deepEqual(changed, ['.gitleaksignore', 'CLAUDE.md', 'e2e/gitleaks-ignore.test.mjs']);
});
