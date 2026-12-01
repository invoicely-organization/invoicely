// INV-213 К16, the check a tool makes on the code of the six shared parts of the top of the screen.
// К16: "Когато компонентите се покажат, тогава всеки цвят, отстояние, радиус, размер на текст и сянка идва от токен на
// темата (`theme.css`): в тях няма произволни стойности на Tailwind (`[...]`), inline `style` и буквални цветове.
// Цветът на `FirmDot` е клас `bg-firm-1` … `bg-firm-8`."
//
// The files of shared/ui are exempt from the lint rules of a screen (the shadcn files there may use arbitrary values and
// style), so this test lints the text of each of the six files as if it were a screen: through
// `eslint --stdin --stdin-filename <a path under apps/web/src/screens>`, nothing is written into the tree. Only the two
// rules of the tokens count here (`invoicely/no-arbitrary-tailwind-values` and the `style` rule); the rule that keeps
// @radix-ui inside shared/ui does not apply to a file that lives there.
//
// Contract this test assumes: the six parts are the files below in apps/web/src/shared/ui.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sharedUi = join(root, 'apps/web/src/shared/ui');
const PARTS = ['logo.tsx', 'icon-button.tsx', 'nav-pills.tsx', 'firm-dot.tsx', 'firm-pill.tsx', 'page-header.tsx'];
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

const asScreen = (file) => `apps/web/src/screens/inv213-${file}`;

test('К16: the probe works: an arbitrary value and an inline style in a file under screens/ break the rules (control)', { timeout: 200_000 }, () => {
  const breaks = tokenRuleBreaks(asScreen('probe.tsx'), 'export const P = () => <div className="w-[13px]" style={{ gap: 8 }} />;\n');
  assert.equal(breaks.length, 2, `the probe did not catch both: ${breaks.join('; ')}`);
});

for (const file of PARTS) {
  test(`К16: ${file} has no arbitrary Tailwind value and no inline style`, { timeout: 200_000 }, () => {
    const code = readFileSync(join(sharedUi, file), 'utf8');
    assert.deepEqual(tokenRuleBreaks(asScreen(file), code), [], `${file} (К16)`);
  });
}

test('К16: the six files have no literal colour and no `style`', () => {
  const hits = [];
  for (const file of PARTS) {
    readFileSync(join(sharedUi, file), 'utf8').split('\n').forEach((line, i) => {
      if (/#[0-9a-fA-F]{3,8}\b|\b(rgb|rgba|hsl|hsla|oklch)\(|\bstyle\s*=/.test(line)) hits.push(`${file}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(hits, [], 'a literal colour or a style in the shared parts (К16)');
});

test('К16: the colour of FirmDot is one of the classes bg-firm-1 … bg-firm-8, all eight written out in firm-dot.tsx', () => {
  const code = readFileSync(join(sharedUi, 'firm-dot.tsx'), 'utf8');
  for (let i = 1; i <= 8; i += 1) assert.match(code, new RegExp(`'bg-firm-${i}'`), `firm-dot.tsx does not name bg-firm-${i} (К16)`);
  const otherBackgrounds = [...code.matchAll(/\bbg-(?!firm-[1-8]\b)[a-z][\w-]*/g)].map((m) => m[0]);
  assert.deepEqual(otherBackgrounds, [], 'FirmDot takes its colour from something other than bg-firm-* (К16)');
});
