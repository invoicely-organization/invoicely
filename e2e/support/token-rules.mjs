// The check of the tokens of the theme on the code of a shared part (INV-213 К16, INV-214 К13): the files of
// apps/web/src/components are exempt from the lint rules of a screen (the shadcn files there may use arbitrary values and
// style), so a test lints the text of such a file as if it were a screen, under a path in apps/web/src/screens; nothing
// is written into the tree. Only the two rules of the tokens count: `invoicely/no-arbitrary-tailwind-values` and the
// `style` rule (`no-restricted-syntax`); the rule that keeps @radix-ui inside components does not apply to a file there.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TOKEN_RULES = new Set(['invoicely/no-arbitrary-tailwind-values', 'no-restricted-syntax']);

// One ESLint of the repo (eslint.config.mjs) for every text of the process, in the process: `pnpm exec eslint` for each
// text would start ESLint again each time.
let eslint;

// The path under apps/web/src/screens that the text of `file` is linted as, for the task `task` (e.g. "inv214").
export const asScreen = (task, file) => `apps/web/src/screens/${task}-${file}`;

// The breaks of the two rules of the tokens in `code`, linted as the file `relPath` (relative to the root of the repo).
export async function tokenRuleBreaks(relPath, code) {
  eslint ??= new ESLint({ cwd: root });
  const results = await eslint.lintText(code, { filePath: join(root, relPath) });
  assert.ok(results.length > 0, `ESLint did not lint ${relPath}`);
  return results
    .flatMap((x) => x.messages)
    .filter((m) => TOKEN_RULES.has(m.ruleId))
    .map((m) => `${m.line}:${m.column} ${m.ruleId}: ${m.message.slice(0, 80)}`);
}

// The lines of the files `files` in the folder `dir` with a literal colour (#hex, rgb(), hsl(), oklch()) or a `style`.
export function literalColourLines(dir, files) {
  const hits = [];
  for (const file of files) {
    readFileSync(join(dir, file), 'utf8').split('\n').forEach((line, i) => {
      if (/#[0-9a-fA-F]{3,8}\b|\b(rgb|rgba|hsl|hsla|oklch)\(|\bstyle\s*=/.test(line)) hits.push(`${file}:${i + 1}: ${line.trim()}`);
    });
  }
  return hits;
}
