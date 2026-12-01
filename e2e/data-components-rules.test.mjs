// INV-214 К13, the check a tool makes on the code of the four shared parts for data (KpiTile, ListRow, KeyValueList,
// SectionLabel) and their stories.
// К13: "Когато компонентите се покажат, тогава всеки цвят, отстояние, радиус, размер на текст и сянка идва от токен на
// темата (`theme.css`): в тях няма произволни стойности на Tailwind (`[...]`), inline `style` и буквални цветове."
//
// The files of shared/ui are exempt from the lint rules of a screen (the shadcn files there may use arbitrary values and
// style), so this test lints the text of each file as if it were a screen: through `eslint --stdin --stdin-filename <a
// path under apps/web/src/screens>`, nothing is written into the tree. Only the two rules of the tokens count here
// (`invoicely/no-arbitrary-tailwind-values` and the `style` rule). The pattern is e2e/shell-components-rules.test.mjs.
//
// Contract this test assumes: the four parts are the files below in apps/web/src/shared/ui, each with its stories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sharedUi = join(root, 'apps/web/src/shared/ui');
const PARTS = ['kpi-tile', 'list-row', 'key-value-list', 'section-label'];
const FILES = PARTS.flatMap((p) => [`${p}.tsx`, `${p}.stories.tsx`]);
const TOKEN_RULES = new Set(['invoicely/no-arbitrary-tailwind-values', 'no-restricted-syntax']);

// The breaks of the two rules of the tokens in `code`, linted as the file `relPath`.
function tokenRuleBreaks(relPath, code) {
  const r = spawnSync('pnpm', ['exec', 'eslint', '--stdin', '--stdin-filename', relPath, '--format', 'json'], {
    cwd: root, input: code, encoding: 'utf8', timeout: 180_000, env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  assert.ok(r.stdout.trim().startsWith('['), `ESLint did not answer for ${relPath}:\n${r.stdout}\n${r.stderr}`);
  return JSON.parse(r.stdout)
    .flatMap((x) => x.messages)
    .filter((m) => TOKEN_RULES.has(m.ruleId))
    .map((m) => `${m.line}:${m.column} ${m.ruleId}: ${m.message.slice(0, 80)}`);
}

const asScreen = (file) => `apps/web/src/screens/inv214-${file}`;

test('К13: the probe works: an arbitrary value and an inline style in a file under screens/ break the rules (control)', { timeout: 200_000 }, () => {
  const breaks = tokenRuleBreaks(asScreen('probe.tsx'), 'export const P = () => <div className="w-[120px]" style={{ gap: 12 }} />;\n');
  assert.equal(breaks.length, 2, `the probe did not catch both: ${breaks.join('; ')}`);
});

for (const file of FILES) {
  test(`К13: ${file} has no arbitrary Tailwind value and no inline style`, { timeout: 200_000 }, () => {
    const code = readFileSync(join(sharedUi, file), 'utf8');
    assert.deepEqual(tokenRuleBreaks(asScreen(file), code), [], `${file} (К13)`);
  });
}

test('К13: the four parts and their stories have no literal colour and no `style`', () => {
  const hits = [];
  for (const file of FILES) {
    readFileSync(join(sharedUi, file), 'utf8').split('\n').forEach((line, i) => {
      if (/#[0-9a-fA-F]{3,8}\b|\b(rgb|rgba|hsl|hsla|oklch)\(|\bstyle\s*=/.test(line)) hits.push(`${file}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(hits, [], 'a literal colour or a style in the shared parts for data (К13)');
});

// The look comes from the named tokens of the theme (theme.css): the number of a tile is text-kpi, the hot tile bg-hot,
// the label of a group tracking-label, the column of the labels a step of the scale (6.6, item 11: w-30, not 120px).
test('К13: the parts take the tokens of the theme the task names', () => {
  const src = (part) => readFileSync(join(sharedUi, `${part}.tsx`), 'utf8');
  for (const token of ['text-kpi', 'bg-hot', 'rounded-3xl', 'bg-card', 'inset-shadow-line-pressed']) {
    assert.match(src('kpi-tile'), new RegExp(`\\b${token}\\b`), `kpi-tile.tsx does not use ${token} (К13)`);
  }
  for (const token of ['rounded-lg', 'bg-muted']) {
    assert.match(src('list-row'), new RegExp(`\\b${token}\\b`), `list-row.tsx does not use ${token} (К13)`);
  }
  assert.match(src('key-value-list'), /\bmd:w-30\b/, 'the column of the labels is not w-30 (К13)');
  assert.match(src('section-label'), /\btracking-label\b/, 'section-label.tsx does not use tracking-label (К13)');
  assert.match(src('section-label'), /\btext-primary-text\b/, 'the accent of section-label.tsx is not text-primary-text (К13)');
});
