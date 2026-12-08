// INV-213 К16, the check a tool makes on the code of the six shared parts of the top of the screen.
// К16: "Когато компонентите се покажат, тогава всеки цвят, отстояние, радиус, размер на текст и сянка идва от токен на
// темата (`theme.css`): в тях няма произволни стойности на Tailwind (`[...]`), inline `style` и буквални цветове.
// Цветът на `FirmDot` е клас `bg-firm-1` … `bg-firm-8`."
//
// The text of each of the six files is linted as if it were a screen (e2e/support/token-rules.mjs).
//
// Contract this test assumes: the six parts are the files below in apps/web/src/components.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asScreen as screenPath, literalColourLines, tokenRuleBreaks } from './support/token-rules.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sharedUi = join(root, 'apps/web/src/components');
const PARTS = ['logo.tsx', 'icon-button.tsx', 'nav-pills.tsx', 'firm-dot.tsx', 'firm-pill.tsx', 'page-header.tsx'];
const asScreen = (file) => screenPath('inv213', file);

test('К16: the probe works: an arbitrary value and an inline style in a file under screens/ break the rules (control)', { timeout: 200_000 }, async () => {
  const breaks = await tokenRuleBreaks(asScreen('probe.tsx'), 'export const P = () => <div className="w-[13px]" style={{ gap: 8 }} />;\n');
  assert.equal(breaks.length, 2, `the probe did not catch both: ${breaks.join('; ')}`);
});

for (const file of PARTS) {
  test(`К16: ${file} has no arbitrary Tailwind value and no inline style`, { timeout: 200_000 }, async () => {
    const code = readFileSync(join(sharedUi, file), 'utf8');
    assert.deepEqual(await tokenRuleBreaks(asScreen(file), code), [], `${file} (К16)`);
  });
}

test('К16: the six files have no literal colour and no `style`', () => {
  assert.deepEqual(literalColourLines(sharedUi, PARTS), [], 'a literal colour or a style in the shared parts (К16)');
});

test('К16: the colour of FirmDot is one of the classes bg-firm-1 … bg-firm-8, all eight written out in firm-dot.tsx', () => {
  const code = readFileSync(join(sharedUi, 'firm-dot.tsx'), 'utf8');
  for (let i = 1; i <= 8; i += 1) assert.match(code, new RegExp(`'bg-firm-${i}'`), `firm-dot.tsx does not name bg-firm-${i} (К16)`);
  const otherBackgrounds = [...code.matchAll(/\bbg-(?!firm-[1-8]\b)[a-z][\w-]*/g)].map((m) => m[0]);
  assert.deepEqual(otherBackgrounds, [], 'FirmDot takes its colour from something other than bg-firm-* (К16)');
});
