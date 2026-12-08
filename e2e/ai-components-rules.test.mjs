// INV-216 К9, the check a tool makes on the code of AiLine and AiBox and their stories.
// К9: "Когато компонентите се покажат, тогава всеки цвят, отстояние, радиус и размер на текст идва от токен на темата
// (`theme.css`): в тях няма произволни стойности на Tailwind (`[...]`), inline `style` и буквални цветове. Искрата е в
// цвета `text-brand`, който никога не се ползва за текст."
//
// The text of each file is linted as if it were a screen (e2e/support/token-rules.mjs, as for INV-213 and INV-214);
// the colours in the browser are checked in e2e/ai-components-browser.test.mjs (К9 there).
//
// Contract this test assumes: the two components are ai-line.tsx and ai-box.tsx in apps/web/src/components, each with
// its stories; the spark is the `Sparkles` of lucide-react in `AiSpark` of ai-line.tsx, which AiBox shows too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asScreen as screenPath, literalColourLines, tokenRuleBreaks } from './support/token-rules.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sharedUi = join(root, 'apps/web/src/components');
const PARTS = ['ai-line', 'ai-box'];
const FILES = PARTS.flatMap((p) => [`${p}.tsx`, `${p}.stories.tsx`]);
const asScreen = (file) => screenPath('inv216', file);
const src = (file) => readFileSync(join(sharedUi, file), 'utf8');

for (const file of FILES) {
  test(`К9: ${file} has no arbitrary Tailwind value and no inline style`, { timeout: 200_000 }, async () => {
    assert.deepEqual(await tokenRuleBreaks(asScreen(file), src(file)), [], `${file} (К9)`);
  });
}

test('К9: AiLine, AiBox and their stories have no literal colour and no `style`', () => {
  assert.deepEqual(literalColourLines(sharedUi, FILES), [], 'a literal colour or a style in AiLine or AiBox (К9)');
});

// The look comes from the named tokens of the theme: the muted small text of the line, the grey and the yellow of the
// box with the colour of a warning for its heading, the radius of a note.
test('К9: the components take the tokens of the theme the task names', () => {
  for (const token of ['text-sm', 'text-muted-foreground']) {
    assert.match(src('ai-line.tsx'), new RegExp(`\\b${token}\\b`), `ai-line.tsx does not use ${token} (К9)`);
  }
  for (const token of ['bg-muted', 'bg-warning-soft', 'text-warning', 'rounded-lg', 'text-sm']) {
    assert.match(src('ai-box.tsx'), new RegExp(`\\b${token}\\b`), `ai-box.tsx does not use ${token} (К9)`);
  }
});

// "Искрата е в цвета text-brand, който никога не се ползва за текст": text-brand is only on the spark (AiSpark of
// ai-line.tsx, which AiBox shows too).
test('К9: text-brand is the colour of the spark and of nothing else', () => {
  for (const part of PARTS) {
    for (const line of src(`${part}.tsx`).split('\n').filter((l) => /\btext-brand\b/.test(l))) {
      assert.match(line, /<Sparkles\b/, `${part}.tsx uses text-brand outside the spark: ${line.trim()} (К9)`);
    }
  }
  assert.match(src('ai-line.tsx'), /<Sparkles className="[^"]*\btext-brand\b/, 'the spark is not text-brand (К9)');
  assert.match(src('ai-box.tsx'), /<AiSpark \/>/, 'the spark of AiBox is not the spark of AiLine (К9)');
});
