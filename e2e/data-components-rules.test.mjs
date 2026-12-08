// INV-214 К13, the check a tool makes on the code of the four shared parts for data (KpiTile, ListRow, KeyValueList,
// SectionLabel) and their stories.
// К13: "Когато компонентите се покажат, тогава всеки цвят, отстояние, радиус, размер на текст и сянка идва от токен на
// темата (`theme.css`): в тях няма произволни стойности на Tailwind (`[...]`), inline `style` и буквални цветове."
//
// The text of each file is linted as if it were a screen (e2e/support/token-rules.mjs, as for INV-213 К16).
//
// Contract this test assumes: the four parts are the files below in apps/web/src/components, each with its stories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asScreen as screenPath, literalColourLines, tokenRuleBreaks } from './support/token-rules.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sharedUi = join(root, 'apps/web/src/components');
const PARTS = ['kpi-tile', 'list-row', 'key-value-list', 'section-label'];
const FILES = PARTS.flatMap((p) => [`${p}.tsx`, `${p}.stories.tsx`]);
const asScreen = (file) => screenPath('inv214', file);

test('К13: the probe works: an arbitrary value and an inline style in a file under screens/ break the rules (control)', { timeout: 200_000 }, async () => {
  const breaks = await tokenRuleBreaks(asScreen('probe.tsx'), 'export const P = () => <div className="w-[120px]" style={{ gap: 12 }} />;\n');
  assert.equal(breaks.length, 2, `the probe did not catch both: ${breaks.join('; ')}`);
});

for (const file of FILES) {
  test(`К13: ${file} has no arbitrary Tailwind value and no inline style`, { timeout: 200_000 }, async () => {
    const code = readFileSync(join(sharedUi, file), 'utf8');
    assert.deepEqual(await tokenRuleBreaks(asScreen(file), code), [], `${file} (К13)`);
  });
}

test('К13: the four parts and their stories have no literal colour and no `style`', () => {
  assert.deepEqual(literalColourLines(sharedUi, FILES), [], 'a literal colour or a style in the shared parts for data (К13)');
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
