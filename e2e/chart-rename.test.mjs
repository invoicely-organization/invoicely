// INV-91: the chart of accounts is called `chart`, not `accounts`.
// One test (or more) per criterion К1-К6 of "Как проверявам", each with its number in the name. К3 (owners.ts) is
// packages/db/chart-owners.test.ts, run by vitest. К7 and К8 (what the task's branch changed) have no test. Sources:
// the task's table "Беше / Става", ADR-011 (30.11.2026) row chart, ADR-003 §4 and §9, Речник "Сметка" ("в кода винаги
// ChartAccount, никога Account").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
// one word for `git grep -w`, so they never match. The address segments bank-accounts and chart-accounts (ADR-002 §9)
// are two words for `git grep -w`, so `accounts` after a hyphen is not a name either (INV-92: the address of one bank
// account is /companies/{companyId}/bank-accounts/{bankAccountId}).

const NAME_USES = [
  { why: 'quoted', re: /['"`]accounts['"`]/ },
  { why: 'path segment', re: /\/accounts\b|(?<!-)\baccounts\// },
  { why: 'object key', re: /(?<!-)\baccounts\s*:(?!\/)/ },
  { why: 'module with level', re: /(?<!-)\baccounts\s*\(L\d\)/ },
  { why: 'markdown table cell', re: /\|\s*`?accounts`?\s*\|/ },
  { why: 'item of a list of names', re: /,\s*accounts\b|(?<!of |-)\baccounts\s*,/ },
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
  // INV-92: the addresses of ADR-002 §9 with a hyphen are allowed; a segment `accounts` of its own is still a name.
  assert.ok(!isName("  path: '/companies/{companyId}/bank-accounts/{bankAccountId}',"));
  assert.ok(!isName('    `/api/v1/companies/${companyId}/chart-accounts/${id}`,'));
  assert.ok(isName("  path: '/companies/{companyId}/accounts/{accountId}',"));
});
