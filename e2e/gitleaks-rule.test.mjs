// INV-203: the gitleaks rule in CLAUDE.md covers a made-up value that is already in an earlier commit of the branch.
// This file: К1, К2, К3 (runs the INV-189 test e2e/gitleaks-ignore.test.mjs, which the task names as К3), К4.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - CLAUDE.md: the rule is the bullet that starts with "- Secret scan (gitleaks):" and runs until the next line that
//   starts with "- " or "#" or a blank line (Agent notes). It is in English, like the rest of the file.
// - .gitleaksignore: a comment line starts with '#'; the header comment is every comment line before the first
//   fingerprint line.
// - К4 compares this branch with main. It is a property of this PR only, so it runs only on the branch of INV-203
//   (local branch name or GITHUB_HEAD_REF in CI starting with "inv-203-") and is skipped elsewhere. The same holds for
//   the part of К2 that compares the fingerprint lines with main.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function git(args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
}

function branchName() {
  if (process.env.GITHUB_HEAD_REF) return process.env.GITHUB_HEAD_REF;
  return git(['rev-parse', '--abbrev-ref', 'HEAD']).out;
}

// The merge base with main when the history is there (a local worktree), else the tip of main fetched now (the shallow
// checkout of a PR in CI).
function baseOfMain() {
  for (const ref of ['origin/main', 'main']) {
    const mb = git(['merge-base', ref, 'HEAD']);
    if (mb.ok && mb.out) return mb.out;
  }
  const fetched = git(['fetch', '--no-tags', '--depth=1', 'origin', 'main']);
  assert.ok(fetched.ok, `cannot fetch main to compare with: ${fetched.err}`);
  return git(['rev-parse', 'FETCH_HEAD']).out;
}

const onThisBranch = /^inv-203-/.test(branchName());

function claudeMd() {
  return readFileSync(join(root, 'CLAUDE.md'), 'utf8');
}

function gitleaksRule() {
  const lines = claudeMd().split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith('- Secret scan (gitleaks):'));
  assert.notEqual(start, -1, 'К1: CLAUDE.md must keep the rule that starts with "- Secret scan (gitleaks):"');
  const rule = [lines[start]];
  for (let i = start + 1; i < lines.length; i += 1) {
    const l = lines[i];
    if (l.trim() === '' || l.startsWith('- ') || l.startsWith('#')) break;
    rule.push(l);
  }
  return rule;
}

function fingerprintsOf(text) {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'));
}

function headerComment(text) {
  const header = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (l === '') continue;
    if (!l.startsWith('#')) break;
    header.push(l.replace(/^#\s?/, ''));
  }
  return header.join(' ');
}

// Task INV-203, К2 ("редовете с отпечатъци не са пипнати"): the two fingerprint lines in .gitleaksignore on main
// (fefb0b9, read 01.12.2026), added by INV-106 and INV-189.
const FINGERPRINTS_ON_MAIN = [
  '4be65bcc7e6618cadf8bcb921691d64d8948ccec:e2e/contract-foundation.test.mjs:generic-api-key:46',
  '116588a5456cce185a426cb313ec3125bb93ca9a:e2e/contract-foundation.test.mjs:generic-api-key:46',
];

// К1, Какво правим 1–3 and Agent notes.
test('К1: CLAUDE.md gitleaks rule has the three cases, allows a branch-commit fingerprint in every task, forbids force push', () => {
  const ruleLines = gitleaksRule();
  const rule = ruleLines.join(' ').replace(/\s+/g, ' ');

  // К1: the old sentence is gone from the whole file.
  assert.ok(!claudeMd().includes('Do not add a fingerprint of a branch commit'), 'К1: the old sentence "Do not add a fingerprint of a branch commit" must be gone');

  // Case 1 (Какво правим 1): before writing the value: no *_KEY/*_TOKEN/*_SECRET names, not like a key (a long random string).
  for (const suffix of ['_KEY', '_TOKEN', '_SECRET']) {
    assert.ok(rule.includes(`*${suffix}`), `К1 case 1: the rule must name *${suffix}`);
  }
  assert.match(rule, /random/i, 'К1 case 1: the rule must say a made-up value should not look like a key (a long random string)');

  // Case 2 (Какво правим 2): value only in the working copy: `gitleaks:allow` on the same line; it survives the squash.
  assert.ok(rule.includes('gitleaks:allow'), 'К1 case 2: the rule must name the comment gitleaks:allow');
  assert.match(rule, /same line/i, 'К1 case 2: gitleaks:allow goes on the same line');
  assert.match(rule, /squash/i, 'К1 case 2: the comment survives the squash merge');

  // Case 3 (Какво правим 3): value already in an earlier commit of this branch: a fingerprint line in .gitleaksignore,
  // in the form the check's log gives, with a comment that it is needed only until the branch is merged.
  assert.match(rule, /(earlier|previous|older|already in a)\s+(\S+\s+){0,3}commit/i, 'К1 case 3: the rule must name the case of a value already in an earlier commit of the branch');
  assert.match(rule, /branch/i, 'К1 case 3: the rule must say the commit is on this branch');
  assert.ok(rule.includes('.gitleaksignore'), 'К1 case 3: the rule must name .gitleaksignore');
  assert.ok(rule.includes('<commit>:<file>:<rule>:<line>'), 'К1 case 3: the rule must give the fingerprint form <commit>:<file>:<rule>:<line>');
  assert.match(rule, /until\b.{0,40}\bmerged?\b/i, 'К1 case 3: the line is needed only until the branch is merged');

  // К1 and Agent notes: "allowed in every task, whatever its scope criterion says", there verbatim.
  assert.match(rule, /allowed in every task/i, 'К1: the rule must say the fingerprint line is "allowed in every task"');
  assert.match(rule, /whatever its scope criterion says/i, 'К1: the rule must say "whatever its scope criterion says"');

  // К1: force push is not done.
  assert.match(rule, /(\bno\b|\bnever\b|\bnot\b|n't)[^.]{0,40}force[- ]push|force[- ]push[^.]{0,60}(\bnot\b|\bnever\b|forbidden)/i, 'К1: the rule must say force push is not done');

  // Agent notes: "до 8 реда".
  assert.ok(ruleLines.length <= 8, `К1: the rule must be at most 8 lines (Agent notes), it has ${ruleLines.length}`);
});

// К2 and Какво правим ("същото се записва с две изречения в заглавния коментар на .gitleaksignore").
test('К2: .gitleaksignore header says when a fingerprint is added and that it holds until the merge; fingerprint lines untouched', () => {
  const text = readFileSync(join(root, '.gitleaksignore'), 'utf8');
  const header = headerComment(text);

  // К2: when: the value is in an earlier commit of the branch.
  assert.match(header, /(earlier|previous|older|already in a)\s+(\S+\s+){0,3}commit/i, 'К2: the header must say a fingerprint is added for a value in an earlier commit of the branch');
  assert.match(header, /branch/i, 'К2: the header must name the branch');
  // К2: the line holds until the merge.
  assert.match(header, /until\b.{0,40}\bmerged?\b/i, 'К2: the header must say the line is needed only until the branch is merged');

  // К2: the existing fingerprint lines are not touched (none removed or changed). A new line is allowed: Какво правим 3
  // allows a fingerprint line in every task, whatever its scope criterion says.
  const lines = fingerprintsOf(text);
  for (const fp of FINGERPRINTS_ON_MAIN) assert.ok(lines.includes(fp), `К2: the line ${fp} must stay`);
  if (onThisBranch) {
    const onMain = git(['show', `${baseOfMain()}:.gitleaksignore`]);
    assert.ok(onMain.ok, `К2: cannot read .gitleaksignore on main: ${onMain.err}`);
    for (const fp of fingerprintsOf(onMain.out)) {
      assert.ok(lines.includes(fp), `К2: the line ${fp} on main must stay unchanged`);
    }
  }
});

// К3: "Когато пусна теста от INV-189 за формата на .gitleaksignore, тогава минава" (the task: "К3 е сегашният тест").
test('К3: the INV-189 test of .gitleaksignore (e2e/gitleaks-ignore.test.mjs) passes', () => {
  const r = spawnSync(process.execPath, ['--test', join(root, 'e2e', 'gitleaks-ignore.test.mjs')], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, `К3: e2e/gitleaks-ignore.test.mjs failed:\n${r.stdout}\n${r.stderr}`);
});

// К4: only CLAUDE.md, .gitleaksignore and one test file (this one) differ from main.
test('К4: the branch differs from main only in CLAUDE.md, .gitleaksignore and the one test file', { skip: onThisBranch ? false : 'К4 is checked only on the branch of INV-203' }, () => {
  const base = baseOfMain();
  const tracked = git(['diff', '--name-only', base]);
  assert.ok(tracked.ok, `К4: git diff failed: ${tracked.err}`);
  const untracked = git(['ls-files', '--others', '--exclude-standard']);
  const changed = [...new Set([...tracked.out.split('\n'), ...untracked.out.split('\n')].filter(Boolean))].sort();
  assert.deepEqual(changed, ['.gitleaksignore', 'CLAUDE.md', 'e2e/gitleaks-rule.test.mjs']); // К4
});
