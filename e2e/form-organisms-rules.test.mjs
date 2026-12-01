// INV-111: the rules around the common parts of the forms that a look at the code checks.
// - К1 (ADR-001 §5, "Какво правим": MoneyInput "само с операции върху текста"): no parseFloat and no toFixed in the
//   sources of shared/components.
// - К5–К7 (ADR-001 §6, "Какво правим": DateInput "работи върху текста, без Date"; `Date` only in shared/date): no
//   `new Date`, `Date.now`, `Date.parse`, `Date.UTC` and no date library in the sources of shared/components.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const componentsDir = join(root, 'apps/web/src/shared/components');

function sources(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

// The non-test sources of shared/components, without comments (a comment may name what it does not do).
function code(path) {
  return readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function definingFiles(name) {
  const re = new RegExp(`\\b(function|const|class)\\s+${name}\\b`);
  return sources(componentsDir).filter((p) => re.test(code(p)));
}

test('К1: MoneyInput and DecimalInput work on the text: no parseFloat and no toFixed in shared/components', () => {
  assert.notDeepEqual(definingFiles('MoneyInput'), [], 'MoneyInput is not defined in apps/web/src/shared/components');
  assert.notDeepEqual(definingFiles('DecimalInput'), [], 'DecimalInput is not defined in apps/web/src/shared/components');
  const found = sources(componentsDir).flatMap((p) =>
    /\bparseFloat\b|\.toFixed\s*\(/.test(code(p)) ? [relative(root, p)] : [],
  );
  assert.deepEqual(found, []); // К1; ADR-001 §5: „без parseFloat“, „само с операции върху текста“
});

test('К7: DateInput works on the text: no Date and no date library in shared/components (Date only in shared/date)', () => {
  assert.notDeepEqual(definingFiles('DateInput'), [], 'DateInput is not defined in apps/web/src/shared/components');
  const found = sources(componentsDir).flatMap((p) => {
    const c = code(p);
    const date = /\bnew\s+Date\b|\bDate\s*\.\s*(now|parse|UTC)\b|\bDate\s*\(/.test(c);
    const lib = /from\s+['"](date-fns|dayjs|moment|luxon|react-day-picker)['"/]/.test(c);
    return date || lib ? [relative(root, p)] : [];
  });
  assert.deepEqual(found, []); // "Какво правим", DateInput: „Работи върху текста, без Date“; ADR-001 §6
});
