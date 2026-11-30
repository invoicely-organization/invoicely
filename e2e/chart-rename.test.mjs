// INV-91: the chart of accounts is called `chart`, not `accounts`.
// One test (or more) per criterion К1-К8 of "Как проверявам", each with its number in the name. К3 (owners.ts) is
// packages/db/chart-owners.test.ts, run by vitest. Sources: the task's table "Беше / Става", ADR-011 (30.11.2026) row
// chart, ADR-003 §4 and §9, Речник "Сметка" ("в кода винаги ChartAccount, никога Account").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MOD = 'apps/api/src/modules';

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

function readText(rel) {
  const file = join(root, rel);
  assert.ok(existsSync(file), `${rel} is missing`);
  return readFileSync(file, 'utf8');
}

// "The code" for К1, К4, К5, К6: files git would commit, without docs/, the locked etalons, the lockfile, `.github/`
// (Yoan's) and test files (the tests name the old names on purpose, to forbid them).
const TEXT_EXT = /\.(ts|tsx|mts|cts|js|mjs|cjs|json|ya?ml|sql|md|html|css)$/;
function codeFiles() {
  return git(['ls-files', '-co', '--exclude-standard'])
    .split('\n')
    .filter(Boolean)
    .filter((f) => TEXT_EXT.test(f))
    .filter((f) => !/^(docs|fixtures\/etalons|\.github)\//.test(f))
    .filter((f) => !/(^|\/)pnpm-lock\.yaml$/.test(f))
    .filter((f) => !/\.test\.(ts|tsx|mjs|js)$/.test(f))
    .filter((f) => existsSync(join(root, f)) && statSync(join(root, f)).isFile());
}

function scan(re, files = codeFiles()) {
  const hits = [];
  for (const f of files) {
    readFileSync(join(root, f), 'utf8').split('\n').forEach((line, i) => {
      if (re.test(line)) hits.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  return hits;
}

// ---------------------------------------------------------------------------------------------------------------
// К1: "Когато потърся apps/api/src/modules/accounts, тогава папката я няма, а apps/api/src/modules/chart има. Nest
// модулът е ChartModule, всички импорти сочат новия път и проверката на типовете минава."

test('К1: apps/api/src/modules/accounts is gone', () => {
  assert.ok(!existsSync(join(root, MOD, 'accounts')), `${MOD}/accounts still exists`); // К1 "папката я няма"
});

test('К1: apps/api/src/modules/chart exists with its index.ts', () => {
  assert.ok(existsSync(join(root, MOD, 'chart', 'index.ts')), `${MOD}/chart/index.ts is missing`); // К1 "chart има"
});

test('К1: the Nest module is ChartModule, in modules/chart/chart.module.ts', () => {
  // К1 "Nest модулът е ChartModule"; ADR-011 "Едно име за едно нещо" (DocumentsModule) and module files
  // `<module>.module.ts`. Yoan in Linear (INV-91): "Добави празен chart.module.ts, който изнася ChartModule, без логика."
  const text = readText(`${MOD}/chart/chart.module.ts`);
  assert.match(text, /@Module\(/, 'chart.module.ts has no @Module');
  assert.match(text, /export\s+class\s+ChartModule\b/, 'chart.module.ts does not export class ChartModule');
});

test('К1: no AccountsModule anywhere in the code', () => {
  assert.deepEqual(scan(/\bAccountsModule\b/), []); // К1 "Nest модулът е ChartModule"
});

test('К1: no import points to the old path modules/accounts', () => {
  // К1 "всички импорти сочат новия път"
  const hits = scan(/(from\s+|import\s*\(?\s*|require\(\s*)['"][^'"]*(modules\/accounts|\.\.?\/accounts)(\/|['"])/);
  assert.deepEqual(hits, []);
});

test('К1: pnpm typecheck passes', { timeout: 600_000 }, () => {
  // К1 "проверката на типовете минава"
  const r = spawnSync('pnpm', ['typecheck'], { cwd: root, encoding: 'utf8', timeout: 600_000 });
  assert.equal(r.status, 0, `pnpm typecheck failed:\n${`${r.stdout ?? ''}\n${r.stderr ?? ''}`.slice(-4000)}`);
});

// ---------------------------------------------------------------------------------------------------------------
// К2: "Когато отворя таблицата на модулите в CLAUDE.md, тогава редът е chart, а ред accounts няма."

function moduleRows() {
  // Rows of the module map: | L0 | <module> | ... |
  return readText('CLAUDE.md')
    .split('\n')
    .filter((l) => /^\|\s*L[0-3]\s*\|/.test(l))
    .map((l) => l.split('|').map((c) => c.trim()).slice(1, -1));
}

test('К2: the module map in CLAUDE.md has the row chart (L0) with chart_accounts and chart_templates', () => {
  const row = moduleRows().find((cells) => cells[1].replace(/`/g, '') === 'chart');
  assert.ok(row, 'CLAUDE.md has no module row "chart"'); // К2 "редът е chart"
  assert.equal(row[0], 'L0'); // ADR-011: chart is L0
  assert.match(row[3], /`chart_accounts`/); // task table: таблица accounts -> chart_accounts
  assert.match(row[3], /`chart_templates`/); // task table: account_templates -> chart_templates
});

test('К2: the module map in CLAUDE.md has no row accounts', () => {
  const rows = moduleRows().filter((cells) => cells[1].replace(/`/g, '') === 'accounts');
  assert.deepEqual(rows, []); // К2 "ред accounts няма"
});

test('К2: CLAUDE.md names no table accounts or account_templates and no module accounts in "Uses also"', () => {
  for (const cells of moduleRows()) {
    for (const cell of cells.slice(2)) {
      // task table: "картата на модулите в CLAUDE.md"; ADR-011: companies "Ползва още" chart
      assert.doesNotMatch(cell, /`(accounts|account_templates)`/, `CLAUDE.md row ${cells[1]}: ${cell}`);
    }
    assert.ok(!cells[5]?.split(',').map((s) => s.trim()).includes('accounts'), `CLAUDE.md row ${cells[1]} still uses accounts`);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// К4: "Когато потърся типа за сметка от сметкоплана, тогава той е ChartAccount, тип Account за нея няма, а колоната,
// която сочи сметка, е chart_account_id." Речник "Сметка": "в кода винаги ChartAccount, никога Account".

test('К4: no type, interface, class or enum named Account in the code', () => {
  const declared = scan(/\b(type|interface|class|enum)\s+Account\b/);
  const used = scan(/(:|<|\bas)\s*Account\b(?!\w)|\bexport\s*\{[^}]*\bAccount\b/);
  assert.deepEqual([...declared, ...used], []); // К4 "тип Account за нея няма"
});

test('К4: a column pointing to an account is chart_account_id, never a bare account_id or accountId', () => {
  // К4 "колоната, която сочи сметка, е chart_account_id"; bank_account_id (a bank account) stays, Какво.
  const hits = scan(/(?<![A-Za-z0-9_])account_id\b|(?<![A-Za-z0-9_])accountId\b/);
  assert.deepEqual(hits, []);
});

// ---------------------------------------------------------------------------------------------------------------
// К5: "Когато прочета коментарите в кода, тогава те ползват новите имена; коментарът в началото на
// modules/chart/index.ts започва с chart."

test('К5: the comment at the top of modules/chart/index.ts starts with chart and names what it owns', () => {
  const lines = readText(`${MOD}/chart/index.ts`).split('\n');
  assert.match(lines[0], /^\/\/\s*chart\b/, `first line: ${lines[0]}`); // К5 "започва с chart"
  assert.match(lines[0], /^\/\/\s*chart\s*\(L0\)/, `first line: ${lines[0]}`); // ADR-011: chart is L0; style of the other modules
  const header = lines.filter((l) => l.startsWith('//')).join(' ');
  // ADR-011 "Входният файл ... започва с кратък коментар какво модулът притежава"; row chart
  for (const t of ['chart_accounts', 'chart_templates', 'categories', 'posting_rules', 'company_posting_rules', 'vat_treatments', 'parameters']) {
    assert.match(header, new RegExp(`\\b${t}\\b`), `the header of modules/chart/index.ts does not name ${t}`);
  }
});

test('К5: the module header comments and owners.ts comments use chart, not accounts or account_templates', () => {
  const files = codeFiles().filter((f) => f.startsWith(`${MOD}/`) && f.endsWith('/index.ts')).concat(['packages/db/owners.ts']);
  const hits = [];
  for (const f of files) {
    readFileSync(join(root, f), 'utf8').split('\n').forEach((line, i) => {
      const c = line.indexOf('//');
      if (c < 0) return;
      const comment = line.slice(c);
      // К5 "коментарите ... ползват новите имена": the lists of tables and modules in these comments are names.
      if (/(?<!of )\baccounts\b|\baccount_templates\b/.test(comment)) hits.push(`${f}:${i + 1}: ${comment}`);
    });
  }
  assert.deepEqual(hits, []);
});

// ---------------------------------------------------------------------------------------------------------------
// К6: "Когато пусна git grep -nw accounts в кода, без docs/ и ADR-ите, тогава няма име на модул или таблица accounts.
// Позволени са bank_accounts и обикновен текст в коментар." Готово е: "К6 е тест, който търси accounts в кода и пази
// от връщане на старото име."
// A match of the word `accounts` is a name (not plain text) when it is quoted, a path segment, an object key, a
// module with its level, a cell of a markdown table, or an item of a comma list. bank_accounts and chart_accounts are
// one word for `git grep -w`, so they never match.

const NAME_USES = [
  { why: 'quoted', re: /['"`]accounts['"`]/ },
  { why: 'path segment', re: /\/accounts\b|\baccounts\// },
  { why: 'object key', re: /\baccounts\s*:(?!\/)/ },
  { why: 'module with level', re: /\baccounts\s*\(L\d\)/ },
  { why: 'markdown table cell', re: /\|\s*`?accounts`?\s*\|/ },
  { why: 'item of a list of names', re: /,\s*accounts\b|(?<!of )\baccounts\s*,/ },
];

test('К6: git grep -nw accounts finds no module or table name accounts in the code', () => {
  const out = spawnSync('git', ['grep', '-nw', 'accounts', '--', '.', ':!docs', ':!fixtures/etalons', ':!.github', ':!pnpm-lock.yaml', ':!*.test.ts', ':!*.test.tsx', ':!*.test.mjs'], {
    cwd: root,
    encoding: 'utf8',
  }).stdout;
  const hits = [];
  for (const line of out.split('\n').filter(Boolean)) {
    const text = line.replace(/^[^:]+:\d+:/, '');
    const use = NAME_USES.find((u) => u.re.test(text));
    if (use) hits.push(`${line.trim()}  <- ${use.why}`);
  }
  assert.deepEqual(hits, []); // К6 "няма име на модул или таблица accounts"
});

test('К6: the guard also covers files not yet committed (untracked, not ignored)', () => {
  // The same rule over every committable file, so a new file with the old name is caught before the commit.
  const hits = [];
  for (const u of NAME_USES) for (const h of scan(new RegExp(`(?=.*\\baccounts\\b)${u.re.source}`))) hits.push(`${h}  <- ${u.why}`);
  assert.deepEqual(hits, []);
});

test('К6: no account_templates table name in the code', () => {
  assert.deepEqual(scan(/\baccount_templates\b/), []); // task table: account_templates -> chart_templates
});

test('К6: the guard itself: each kind of old name is caught and bank_accounts is allowed', () => {
  // Control for the rule above, with lines like the ones on main before INV-91.
  const isName = (l) => NAME_USES.some((u) => u.re.test(l));
  assert.ok(isName("  accounts: { level: 0, alsoUses: [] },")); // .dependency-cruiser.mjs on main
  assert.ok(isName("  companies: { level: 0, alsoUses: ['accounts'] },"));
  assert.ok(isName('// accounts (L0): owns accounts, account_templates, categories'));
  assert.ok(isName('// companies (L0): owns companies; uses workspaces, audit, accounts.'));
  assert.ok(isName('| L0 | accounts | chart of accounts and reference rules | `accounts` |'));
  assert.ok(isName("import { x } from '../accounts/index.js';"));
  assert.ok(isName("export const accounts = pgTable('accounts', {});"));
  assert.ok(!isName('| L0 | chart | chart of accounts and reference rules | `chart_accounts` |')); // plain text
  assert.ok(!isName('// the chart of accounts of the company')); // К6 "обикновен текст в коментар"
  assert.ok(!isName("  bank: ['bank_accounts', 'import_mappings'],")); // К6 "Позволени са bank_accounts"
});

// ---------------------------------------------------------------------------------------------------------------
// К7: "Когато сравня клона с main, тогава няма нов или променен файл с миграция, няма нова таблица и няма промени в
// .github/." К8: "Когато пусна тестовете, тогава всички, които минаваха преди, минават и сега; в очакванията им са
// сменени само пътищата и имената."
// Both compare this task's branch with main, so they run only on the INV-91 branch (locally, or in CI on its PR, where
// GITHUB_HEAD_REF is the branch). The part of К8 "всички, които минаваха преди, минават и сега" is `pnpm test` itself.

function branchName() {
  if (process.env.GITHUB_HEAD_REF) return process.env.GITHUB_HEAD_REF;
  try {
    return git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  } catch {
    return '';
  }
}
const ON_INV_91 = /^inv-91\b/i.test(branchName());

// The base to compare with: the merge base with main when the history has it, else main's tree (a shallow CI checkout
// of the PR merge commit, whose diff with main is exactly the branch).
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

const MIGRATION = /(^|\/)(migrations?|drizzle)\/|\.sql$/i;

test('К7: against main, no migration file is added or changed', { skip: !ON_INV_91 && 'compares the INV-91 branch with main' }, () => {
  const hits = changes(base()).filter(([s, f]) => s !== 'D' && MIGRATION.test(f));
  assert.deepEqual(hits, []); // К7 "няма нов или променен файл с миграция"
});

test('К7: against main, no new table is declared', { skip: !ON_INV_91 && 'compares the INV-91 branch with main' }, () => {
  const b = base();
  const files = changes(b).filter(([s, f]) => s !== 'D' && /\.(ts|mts|js|mjs|sql)$/.test(f) && !/\.test\./.test(f)).map(([, f]) => f);
  const hits = [];
  for (const f of files) {
    const diff = git(['diff', '-U0', b, '--', f]) || readFileSync(join(root, f), 'utf8').replace(/^/gm, '+');
    for (const line of diff.split('\n')) {
      if (/^\+(?!\+\+)/.test(line) && /\bpgTable\s*\(|\.table\s*\(\s*['"]|create\s+table/i.test(line)) hits.push(`${f}: ${line}`);
    }
  }
  assert.deepEqual(hits, []); // К7 "няма нова таблица"; Какво "Поведение, таблици, миграции и логика не се сменят"
});

test('К7: against main, nothing in .github/ changed', { skip: !ON_INV_91 && 'compares the INV-91 branch with main' }, () => {
  const hits = changes(base()).filter(([, f]) => f.startsWith('.github/'));
  assert.deepEqual(hits, []); // К7 "няма промени в .github/"
});

// К8: in a test file that exists on main, every changed line is the old line with only the names of this task
// changed (task table "Беше / Става"; modules/accounts -> modules/chart is the path).
const RENAMES = [
  [/\bchart_accounts\b/g, 'accounts'],
  [/\bchart_templates\b/g, 'account_templates'],
  [/\bchart_account_id\b/g, 'account_id'],
  [/\bChartModule\b/g, 'AccountsModule'],
  [/\bChartAccount\b/g, 'Account'],
  [/\bchart\b/g, 'accounts'],
];
const toOld = (l) => RENAMES.reduce((s, [re, old]) => s.replace(re, old), l);

test('К8: no test that existed on main is deleted', { skip: !ON_INV_91 && 'compares the INV-91 branch with main' }, () => {
  const hits = changes(base()).filter(([s, f]) => s === 'D' && /\.test\.(ts|tsx|mjs)$/.test(f));
  assert.deepEqual(hits, []); // К8 "всички, които минаваха преди, минават и сега"
});

test('К8: in the tests that existed on main only paths and names changed', { skip: !ON_INV_91 && 'compares the INV-91 branch with main' }, () => {
  const b = base();
  const modified = changes(b).filter(([s, f]) => s === 'M' && /\.test\.(ts|tsx|mjs)$/.test(f)).map(([, f]) => f);
  const problems = [];
  for (const f of modified) {
    const removed = [];
    const added = [];
    for (const line of git(['diff', '-U0', b, '--', f]).split('\n')) {
      if (line.startsWith('---') || line.startsWith('+++')) continue;
      if (line.startsWith('-')) removed.push(line.slice(1));
      else if (line.startsWith('+')) added.push(toOld(line.slice(1)));
    }
    // К8 "в очакванията им са сменени само пътищата и имената"
    if (JSON.stringify([...removed].sort()) !== JSON.stringify([...added].sort())) {
      problems.push(`${f}: changed beyond the renames\n- ${removed.join('\n- ')}\n+ (as old names) ${added.join('\n+ ')}`);
    }
  }
  assert.deepEqual(problems, []);
});
