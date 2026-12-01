// INV-161: the checks a tool makes on the code of the screen "Номерация": К12 (`pnpm lint` passes on the new files; no
// text in JSX, no arbitrary Tailwind values, no inline `style`, no literal colours) and К13 (the branch changes only
// apps/web/**, e2e/** and README.md; no new dependency).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - the slices of Agent notes (ADR-001 §2): apps/web/src/entities/sequence, apps/web/src/features/sequence-start and
//   apps/web/src/screens/numbering, each with `index.ts` and `texts.ts` (ADR-001 §2, §14);
// - К12: ESLint of the root config (the rules of INV-100 and ADR-001 §14, run by `pnpm lint` as `eslint .`) passes on
//   these slices; the static scan below repeats the four bans of К12 on their non-test source files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rel = (abs) => relative(root, abs).split(sep).join('/');

// Agent notes: `entities/sequence`, `features/sequence-start`, `screens/numbering`.
const SLICES = ['apps/web/src/entities/sequence', 'apps/web/src/features/sequence-start', 'apps/web/src/screens/numbering'];

function walk(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const sourceFiles = () =>
  SLICES.flatMap((s) => walk(join(root, s))).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f));

test('К12: the slices entities/sequence, features/sequence-start and screens/numbering exist, each with index.ts and texts.ts', () => {
  const missing = SLICES.flatMap((s) => ['index.ts', 'texts.ts'].map((f) => `${s}/${f}`)).filter((f) => !existsSync(join(root, f)));
  assert.deepEqual(missing, []); // Agent notes: ADR-001 §2; ADR-001 §14: the texts of a slice in its texts.ts
});

test('К12: ESLint (the rules of `pnpm lint`) passes on the new slices', { timeout: 300_000 }, () => {
  const present = SLICES.filter((s) => existsSync(join(root, s)));
  assert.deepEqual(present, SLICES, 'the slices of the screen are not there yet');
  const r = spawnSync('pnpm', ['exec', 'eslint', '--max-warnings', '0', ...SLICES], {
    cwd: root,
    encoding: 'utf8',
    timeout: 280_000,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  assert.equal(r.status, 0, `eslint found problems in the new files:\n${r.stdout}\n${r.stderr}`); // К12: минава
});

// К12: "няма текст в JSX, произволни стойности на Tailwind, inline style и буквални цветове".
const BANS = [
  { what: 'inline style', re: /\bstyle\s*=\s*\{/ },
  { what: 'an arbitrary Tailwind value', re: /\b[a-z][\w:-]*-\[[^\]\s]+\]/ },
  { what: 'a literal colour', re: /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch)\(/ },
  {
    what: 'a colour of the Tailwind palette',
    re: /\b(?:text|bg|border|ring|outline|fill|stroke|from|to|via|decoration|divide|placeholder|accent|caret|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-\d{2,3})?\b/,
  },
];

test('К12: the new files have no inline style, arbitrary Tailwind values or literal colours', () => {
  const files = sourceFiles();
  assert.ok(files.some((f) => f.endsWith('.tsx')), 'no components in the new slices yet');
  const problems = [];
  for (const file of files) {
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (/^\s*(\/\/|\*)/.test(line)) return; // comments
        for (const ban of BANS) if (ban.re.test(line)) problems.push(`${rel(file)}:${i + 1}: ${ban.what}: ${line.trim()}`);
      });
  }
  assert.deepEqual(problems, []); // К12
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
const ON_INV_161 = /^inv-161\b/i.test(branchName());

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

test('К13: against main, the branch changes only apps/web/**, e2e/** and README.md', { skip: !ON_INV_161 && 'compares the INV-161 branch with main' }, () => {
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

test('К13: against main, no package.json gains a dependency', { skip: !ON_INV_161 && 'compares the INV-161 branch with main' }, () => {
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
