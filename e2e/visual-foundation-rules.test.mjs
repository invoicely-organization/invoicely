// INV-100: the visual foundation, the checks a tool makes on the code (К1 and К3 statically, К4–К7, К10–К12).
// The browser checks (К1, К2, К3, К8, К9) are in e2e/visual-foundation-browser.test.mjs.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - К4, К5, К7: the rules are ESLint rules in the root eslint.config.mjs (run by `pnpm lint` as `eslint .`; Agent notes:
//   "eslint-plugin-better-tailwindcss или собствено правило"; the Supabase import rule is the same kind). The probe
//   files are linted through `eslint --stdin --stdin-filename <path under apps/web/src>`, so nothing is written into
//   the tree and no other e2e file that runs `pnpm lint` sees them;
// - К6: "проверката в CI" is the test К6 below, run by `pnpm test` in CI: it scans every file under apps/web/src;
// - the theme file is the one CSS file under apps/web/src with Tailwind v4's `@theme` ("Какво правим" 1: "Един CSS файл").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const webSrc = join(root, 'apps/web/src');
const rel = (abs) => relative(root, abs).split(sep).join('/');

function walk(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const TEXT_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|css|html|json|svg|md)$/;
const inSharedUi = (abs) => rel(abs).startsWith('apps/web/src/shared/ui/');

function themeFiles() {
  return walk(webSrc).filter((f) => f.endsWith('.css') && /@theme\b/.test(readFileSync(f, 'utf8')));
}

// ---------------------------------------------------------------------------------------------------------------
// ESLint on a probe file that is not written to disk.

function eslintProbe(relPath, code) {
  const r = spawnSync('pnpm', ['exec', 'eslint', '--stdin', '--stdin-filename', relPath, '--format', 'json'], {
    cwd: root,
    input: code,
    encoding: 'utf8',
    timeout: 180_000,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  let results;
  try {
    results = JSON.parse(r.stdout);
  } catch {
    assert.fail(`eslint did not print JSON for ${relPath} (exit ${r.status}):\n${r.stdout}\n${r.stderr}`);
  }
  const messages = results.flatMap((x) => x.messages);
  const errors = messages.filter((m) => m.severity === 2);
  // A parse error would make any probe red for the wrong reason.
  assert.ok(!errors.some((m) => m.fatal), `the probe ${relPath} did not parse: ${JSON.stringify(errors)}`);
  return { status: r.status, errors, text: errors.map((m) => `${m.ruleId}: ${m.message}`).join('\n') };
}

const PROBE = 'inv100-lint-probe';
const component = (attrs) => `export function Probe() {\n  return <div ${attrs} />;\n}\n`;

// ---------------------------------------------------------------------------------------------------------------
// К1 (statically): "полетата и бутонът са от shared/ui ... Бутон или поле с вида по подразбиране на браузъра няма."

test('К1: no raw <button>, <input>, <select> or <textarea> in apps/web/src outside shared/ui (they come from shared/ui)', () => {
  const hits = [];
  for (const f of walk(webSrc).filter((x) => x.endsWith('.tsx') && !inSharedUi(x))) {
    const lines = readFileSync(f, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/<(button|input|select|textarea)\b/.test(line)) hits.push(`${rel(f)}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(hits, [], 'a screen uses a browser control directly instead of the shared/ui component (К1)');
});

test('К1: shared/ui has the shadcn button, input and label that the login uses', () => {
  for (const name of ['button', 'input', 'label']) {
    // "Какво правим" 2: "Компонентите в shared/ui (shadcn/ui ...)"; ADR-001 §19: kebab-case file names.
    assert.ok(existsSync(join(webSrc, 'shared/ui', `${name}.tsx`)), `apps/web/src/shared/ui/${name}.tsx is missing (К1)`);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// К3 (statically): "„Фирми“ показва заглавие и PageState с „Още нямаш фирми“".

test('К3: PageState is exported from apps/web/src/shared/components and the screens use it', () => {
  const shared = walk(join(webSrc, 'shared/components')).filter((f) => /\.(ts|tsx)$/.test(f));
  assert.ok(
    shared.some((f) => /export\s+(function|const)\s+PageState\b|export\s*\{[^}]*\bPageState\b/.test(readFileSync(f, 'utf8'))),
    'no file in apps/web/src/shared/components exports PageState ("Какво правим" 2; ADR-001 §2, §13)',
  );
  const screens = walk(join(webSrc, 'screens')).filter((f) => /\.(ts|tsx)$/.test(f));
  assert.ok(
    screens.some((f) => /<PageState\b/.test(readFileSync(f, 'utf8'))),
    'no screen renders <PageState> (К3: „Фирми“ shows PageState with „Още нямаш фирми“)',
  );
});

// ---------------------------------------------------------------------------------------------------------------
// К4: "Когато файл в apps/web/src извън shared/ui има клас с произволна стойност (например className="w-[13px]" или
// bg-[#f97316]), тогава pnpm lint пада с грешка, която казва кой токен да се ползва. Тестът е с примерен файл."

for (const cls of ['w-[13px]', 'mt-[7px]', 'bg-[#f97316]']) {
  test(`К4: className="${cls}" in a feature fails the lint with an error that points to a token`, { timeout: 200_000 }, () => {
    const r = eslintProbe(`apps/web/src/features/${PROBE}/probe.tsx`, component(`className="${cls}"`));
    assert.ok(r.errors.length > 0, `ESLint passed className="${cls}" outside shared/ui (К4)`); // К4: "pnpm lint пада"
    // К4: "с грешка, която казва кой токен да се ползва"
    assert.match(r.text, /токен|token|theme|тема/i, `the error for "${cls}" does not say which token to use:\n${r.text}`);
  });
}

test('К4: an arbitrary value in a screen and in shared/components fails the lint too (outside shared/ui)', { timeout: 200_000 }, () => {
  for (const path of [`apps/web/src/screens/${PROBE}/probe.tsx`, `apps/web/src/shared/components/${PROBE}.tsx`]) {
    const r = eslintProbe(path, component('className="w-[13px]"'));
    assert.ok(r.errors.length > 0, `ESLint passed className="w-[13px]" in ${path} (К4)`);
  }
});

test('К4: the same probe with scale and token classes (w-4 mt-2 bg-primary) lints clean (control)', { timeout: 200_000 }, () => {
  const r = eslintProbe(`apps/web/src/features/${PROBE}/probe.tsx`, component('className="w-4 mt-2 bg-primary"'));
  assert.deepEqual(r.errors, [], 'the control probe fails the lint, so the К4 failures may have another reason');
});

test('К4: shadcn files in shared/ui may have arbitrary values (Agent notes: var(--radix-…))', { timeout: 200_000 }, () => {
  const r = eslintProbe(
    `apps/web/src/shared/ui/${PROBE}.tsx`,
    component('className="w-[13px] max-h-[var(--radix-dropdown-menu-content-available-height)]"'),
  );
  assert.deepEqual(r.errors, [], `ESLint refuses an arbitrary value inside shared/ui:\n${r.text}`); // Agent notes: "там правилото не важи"
});

// ---------------------------------------------------------------------------------------------------------------
// К5: "Когато .tsx извън shared/ui има style={{…}}, тогава pnpm lint пада."

test('К5: style={{…}} in a .tsx feature fails the lint', { timeout: 200_000 }, () => {
  const r = eslintProbe(`apps/web/src/features/${PROBE}/probe.tsx`, component('style={{ marginTop: 7 }}'));
  assert.ok(r.errors.length > 0, 'ESLint passed an inline style outside shared/ui (К5)'); // К5: "pnpm lint пада"
});

test('К5: style={{…}} in a screen fails the lint', { timeout: 200_000 }, () => {
  const r = eslintProbe(`apps/web/src/screens/${PROBE}/probe.tsx`, component('style={{ width: 13 }}'));
  assert.ok(r.errors.length > 0, 'ESLint passed an inline style in a screen (К5)');
});

test('К5: the same probe without style lints clean (control), and shared/ui may use style ("Какво правим" 5)', { timeout: 200_000 }, () => {
  const control = eslintProbe(`apps/web/src/features/${PROBE}/probe.tsx`, component('className="mt-2"'));
  assert.deepEqual(control.errors, [], 'the control probe fails the lint, so the К5 failure may have another reason');
  const ui = eslintProbe(`apps/web/src/shared/ui/${PROBE}.tsx`, component('style={{ marginTop: 7 }}'));
  assert.deepEqual(ui.errors, [], `ESLint refuses style inside shared/ui ("Извън shared/ui важат три забрани"):\n${ui.text}`);
});

// ---------------------------------------------------------------------------------------------------------------
// К6: "Когато файл в apps/web/src извън файла на темата има буквален цвят (#f97316, rgb(…), hsl(…)), тогава проверката в
// CI пада." This test is that check: `pnpm test` runs it in CI.

const LITERAL_COLOR = /(?<![\w&#])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?)\(/gi;

function literalColors(text) {
  const hits = [];
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(LITERAL_COLOR)) hits.push({ line: i + 1, match: m[0] });
  });
  return hits;
}

test('К6: the check finds a literal colour in a sample file (#f97316, rgb(…), hsl(…)) and nothing in token classes', () => {
  // The examples of К6.
  assert.deepEqual(literalColors("const brand = '#f97316';").map((h) => h.match), ['#f97316']);
  assert.deepEqual(literalColors('.x { color: rgb(249, 115, 22); }').map((h) => h.match), ['rgb(']);
  assert.deepEqual(literalColors('.x { color: hsl(24 95% 53%); }').map((h) => h.match), ['hsl(']);
  assert.deepEqual(literalColors('<div className="bg-[#f97316]" />').map((h) => h.match), ['#f97316']);
  // Not colours: token classes, CSS variables, a link to an anchor.
  assert.deepEqual(literalColors('<a className="bg-primary text-primary-foreground ring-ring" href="#main" />'), []);
  assert.deepEqual(literalColors('.x { color: var(--primary); }'), []);
});

test('К6: the theme is one CSS file under apps/web/src with @theme', () => {
  const files = themeFiles().map(rel);
  assert.equal(files.length, 1, `expected one theme file with @theme ("Какво правим" 1: "Един CSS файл"), found: ${JSON.stringify(files)}`);
});

test('К6: no file in apps/web/src outside the theme file has a literal colour', () => {
  const theme = new Set(themeFiles());
  assert.ok(theme.size > 0, 'there is no theme file with @theme, so every colour must come from somewhere else (К6)');
  const hits = [];
  for (const f of walk(webSrc).filter((x) => TEXT_FILE.test(x) && !theme.has(x))) {
    for (const h of literalColors(readFileSync(f, 'utf8'))) hits.push(`${rel(f)}:${h.line}: ${h.match}`);
  }
  assert.deepEqual(hits, [], 'literal colours outside the theme file (К6); use a token from the theme');
});

// ---------------------------------------------------------------------------------------------------------------
// К7: "Когато feature вкара @radix-ui/* направо, вместо компонент от shared/ui, тогава pnpm lint пада."

const radixImport = "import * as DialogPrimitive from '@radix-ui/react-dialog';\n\nexport const Root = DialogPrimitive.Root;\n";

test('К7: a feature importing @radix-ui/react-dialog directly fails the lint', { timeout: 200_000 }, () => {
  const r = eslintProbe(`apps/web/src/features/${PROBE}/probe.tsx`, radixImport);
  assert.ok(r.errors.length > 0, 'ESLint passed a direct @radix-ui import in a feature (К7)'); // К7: "pnpm lint пада"
});

test('К7: a screen importing @radix-ui/react-dropdown-menu directly fails the lint', { timeout: 200_000 }, () => {
  const r = eslintProbe(
    `apps/web/src/screens/${PROBE}/probe.tsx`,
    "import { Root } from '@radix-ui/react-dropdown-menu';\n\nexport const Menu = Root;\n",
  );
  assert.ok(r.errors.length > 0, 'ESLint passed a direct @radix-ui import in a screen (К7)');
});

test('К7: importing the component from shared/ui lints clean (control), and shared/ui itself may import @radix-ui', { timeout: 200_000 }, () => {
  const control = eslintProbe(
    `apps/web/src/features/${PROBE}/probe.tsx`,
    "import { Dialog } from '../../shared/ui/dialog';\n\nexport const Root = Dialog;\n",
  );
  assert.deepEqual(control.errors, [], `the control probe fails the lint, so the К7 failure may have another reason:\n${control.text}`);
  const ui = eslintProbe(`apps/web/src/shared/ui/${PROBE}.tsx`, radixImport);
  assert.deepEqual(ui.errors, [], `ESLint refuses @radix-ui inside shared/ui, where shadcn needs it:\n${ui.text}`);
});

// ---------------------------------------------------------------------------------------------------------------
// К10: "Текстовете „Вход“, „Изход“ и „Още нямаш фирми“ не са сменени." (The INV-68 tests themselves run in `pnpm test`.)

test('К10: the texts "Вход", "Изход" and "Още нямаш фирми" are still in the texts of apps/web', () => {
  const texts = walk(webSrc)
    .filter((f) => /(^|[/\\])texts\.ts$/.test(f))
    .map((f) => readFileSync(f, 'utf8'))
    .join('\n');
  for (const t of ['Вход', 'Изход', 'Още нямаш фирми']) {
    assert.match(texts, new RegExp(`(['"\`])${t}\\1`), `the text "${t}" is not in any texts.ts (К10; ADR-001 §14)`);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// К11: "Когато отворя README, тогава има раздел „Вид и компоненти“: къде е темата, как се добавя компонент от shadcn и
// четирите забрани от „Какво правим“, т. 5."

function readmeSection(title) {
  const lines = readFileSync(join(root, 'README.md'), 'utf8').split('\n');
  const start = lines.findIndex((l) => new RegExp(`^#{1,6}\\s+${title}\\s*$`).test(l));
  if (start < 0) return null;
  const level = /^#+/.exec(lines[start])[0].length;
  const end = lines.findIndex((l, i) => i > start && /^#+\s/.test(l) && /^#+/.exec(l)[0].length <= level);
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n');
}

test('К11: README has the section "Вид и компоненти"', () => {
  assert.notEqual(readmeSection('Вид и компоненти'), null, 'README.md has no heading "Вид и компоненти" (К11)');
});

test('К11: the section says where the theme is (the path of the theme file)', () => {
  const s = readmeSection('Вид и компоненти') ?? '';
  const files = themeFiles().map((f) => rel(f).replace(/^apps\/web\//, ''));
  assert.equal(files.length, 1, 'there is no single theme file to name (К6, К11)');
  assert.ok(s.includes(files[0]), `the section does not name the theme file ${files[0]} (К11: "къде е темата")`);
});

test('К11: the section says how to add a shadcn component', () => {
  const s = readmeSection('Вид и компоненти') ?? '';
  assert.match(s, /shadcn/i, 'the section does not mention shadcn (К11)');
  assert.match(s, /shadcn\S*\s+add\b/i, 'the section does not show the shadcn "add" command (К11: "как се добавя компонент")');
});

test('К11: the section lists the four bans of "Какво правим" 5', () => {
  const s = readmeSection('Вид и компоненти') ?? '';
  assert.match(s, /произволн/i, 'ban 1 (arbitrary values in Tailwind classes) is missing (К11)');
  assert.match(s, /\bstyle\b/, 'ban 2 (inline style) is missing (К11)');
  assert.match(s, /@radix-ui/, 'ban 3 (direct @radix-ui imports) is missing (К11)');
  assert.match(s, /буквал\S*\s+цв|#hex|rgb\(|hsl\(/i, 'ban 4 (literal colours outside the theme) is missing (К11)');
});

// ---------------------------------------------------------------------------------------------------------------
// К12: "Когато сравня клона с main, тогава промени има само в apps/web, в настройките на линтера и в README. Api, базата
// и .github/ не са пипани." Like INV-91's К7 (e2e/chart-rename.test.mjs), it runs only on the INV-100 branch.
// Also allowed: e2e/ (the tests "Готово е" asks for) and package.json / pnpm-lock.yaml (the dependencies of apps/web and
// of the linter: a dependency changes the lock file).

const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function branchName() {
  if (process.env.GITHUB_HEAD_REF) return process.env.GITHUB_HEAD_REF;
  try {
    return git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  } catch {
    return '';
  }
}
const ON_INV_100 = /^inv-100\b/i.test(branchName());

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

const ALLOWED = [
  /^apps\/web\//, // К12: "в apps/web"
  /^(eslint\.config\.(mjs|js|cjs|ts)|\.dependency-cruiser\.(mjs|cjs|js))$/, // К12: "в настройките на линтера"
  /^README\.md$/, // К12: "и в README"
  /^e2e\//, // "Готово е, когато": К1–К12 have automated tests
  /^(package\.json|pnpm-lock\.yaml)$/, // the dependencies (shadcn, Tailwind, the lint plugin, axe)
];

test('К12: against main, the branch changes only apps/web, the linter settings, README, tests and dependencies', { skip: !ON_INV_100 && 'compares the INV-100 branch with main' }, () => {
  const outside = changedFiles(base()).filter((f) => !ALLOWED.some((re) => re.test(f)));
  assert.deepEqual(outside, []); // К12
});

test('К12: against main, apps/api, packages/ (the database) and .github/ are not touched', { skip: !ON_INV_100 && 'compares the INV-100 branch with main' }, () => {
  const touched = changedFiles(base()).filter((f) => /^(apps\/api\/|packages\/|\.github\/)/.test(f));
  assert.deepEqual(touched, []); // К12: "Api, базата и .github/ не са пипани."
});
