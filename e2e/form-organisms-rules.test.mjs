// INV-111: the rules around the common parts of the forms that a look at the code checks.
// - К1 (ADR-001 §5, "Какво правим": MoneyInput "само с операции върху текста"): no parseFloat and no toFixed in the
//   sources of shared/components.
// - К5–К7 (ADR-001 §6, "Какво правим": DateInput "работи върху текста, без Date"; `Date` only in shared/date): no
//   `new Date`, `Date.now`, `Date.parse`, `Date.UTC` and no date library in the sources of shared/components.
// - К13: against main, the branch changes only apps/web/**, e2e/** and README.md, and adds no dependency. Like INV-100's
//   К12 (e2e/visual-foundation-rules.test.mjs), it runs only on the INV-111 branch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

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

// ---------------------------------------------------------------------------------------------------------------
// К13: "Когато сравня клона с main, тогава промени има само в apps/web/**, e2e/** и README.md; нова зависимост не е
// добавена."

const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function branchName() {
  if (process.env.GITHUB_HEAD_REF) return process.env.GITHUB_HEAD_REF;
  try {
    return git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  } catch {
    return '';
  }
}
const ON_INV_111 = /^inv-111\b/i.test(branchName());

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

function changedFiles(b) {
  const tracked = git(['diff', '--name-only', '--no-renames', b]).split('\n').filter(Boolean);
  const untracked = git(['ls-files', '-o', '--exclude-standard']).split('\n').filter(Boolean);
  return [...new Set([...tracked, ...untracked])];
}

const ALLOWED = [/^apps\/web\//, /^e2e\//, /^README\.md$/]; // К13

test('К13: against main, the branch changes only apps/web/**, e2e/** and README.md', { skip: !ON_INV_111 && 'compares the INV-111 branch with main' }, () => {
  const outside = changedFiles(base()).filter((f) => !ALLOWED.some((re) => re.test(f)));
  assert.deepEqual(outside, []); // К13
});

function dependencies(text) {
  if (text === null) return [];
  const pkg = JSON.parse(text);
  return ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap((k) =>
    Object.keys(pkg[k] ?? {}).map((name) => `${k}:${name}`),
  );
}

test('К13: against main, no package.json gains a dependency', { skip: !ON_INV_111 && 'compares the INV-111 branch with main' }, () => {
  const b = base();
  const manifests = git(['ls-files', 'package.json', '**/package.json']).split('\n').filter((f) => f && !f.includes('node_modules'));
  const added = manifests.flatMap((file) => {
    let before = null;
    try {
      before = git(['show', `${b}:${file}`]);
    } catch {
      // a new package.json: everything in it is new
    }
    const old = new Set(dependencies(before));
    return dependencies(readFileSync(join(root, file), 'utf8'))
      .filter((d) => !old.has(d))
      .map((d) => `${file} ${d}`);
  });
  assert.deepEqual(added, []); // К13: нова зависимост не е добавена
});
