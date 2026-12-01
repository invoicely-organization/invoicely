// INV-105: what a look at the code of FileViewer and FileDropzone checks.
// - К12: the two components are built only from the atoms of shared/ui and Tailwind classes on the theme tokens (INV-100):
//   no arbitrary values, no inline `style`, no literal colours; no raw <button>/<input>; texts only in texts.ts; they
//   import nothing from entities, features or shared/api (Agent notes); `pnpm lint` (ESLint) passes on them.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides): the sources of the two
// components are the non-test files under apps/web/src/shared/components whose path has `file-viewer` or
// `file-dropzone` (ADR-001 §19, kebab-case), plus the files that define `FileViewer` and `FileDropzone`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const componentsDir = join(root, 'apps/web/src/shared/components');
const rel = (abs) => relative(root, abs).split(sep).join('/');

function sources(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

// The code without comments (a comment may name what it does not do).
function code(path) {
  return readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const defines = (name) => (p) => new RegExp(`\\b(function|const|class)\\s+${name}\\b`).test(code(p));

function componentFiles() {
  const all = sources(componentsDir);
  const byName = all.filter((p) => /file-(viewer|dropzone)/.test(rel(p)) && !/(^|\/)texts\.ts$/.test(rel(p)));
  const byDefinition = all.filter((p) => defines('FileViewer')(p) || defines('FileDropzone')(p));
  return [...new Set([...byName, ...byDefinition])];
}

function eachLine(files, re) {
  const hits = [];
  for (const f of files) {
    code(f)
      .split('\n')
      .forEach((line, i) => {
        if (re.test(line)) hits.push(`${rel(f)}:${i + 1}: ${line.trim()}`);
      });
  }
  return hits;
}

test('К12: FileViewer and FileDropzone are defined in apps/web/src/shared/components and exported from its index.ts', () => {
  const all = sources(componentsDir);
  assert.notDeepEqual(all.filter(defines('FileViewer')), [], 'FileViewer is not defined in apps/web/src/shared/components'); // ADR-001 §2
  assert.notDeepEqual(all.filter(defines('FileDropzone')), [], 'FileDropzone is not defined in apps/web/src/shared/components');
  const index = readFileSync(join(componentsDir, 'index.ts'), 'utf8');
  assert.match(index, /\bFileViewer\b/, 'index.ts does not export FileViewer');
  assert.match(index, /\bFileDropzone\b/, 'index.ts does not export FileDropzone');
});

test('К12: no inline style and no arbitrary Tailwind values in the two components', () => {
  const files = componentFiles();
  assert.ok(files.length > 0, 'no source of FileViewer or FileDropzone was found');
  assert.deepEqual(eachLine(files, /\bstyle\s*=\s*\{/), [], 'inline `style` (К12: „няма ... inline style“)');
  // К12: „няма произволни стойности“ (w-[137%], [--zoom:2]); Agent notes: „правилото от INV-100 спира w-[137%]“
  assert.deepEqual(eachLine(files, /[a-z0-9]-\[[^\]\s]+\]|['"`\s]\[--[\w-]+:/), [], 'arbitrary values in classes');
});

test('К12: no literal colours in the two components (no #hex, rgb(), hsl() and no palette classes such as text-blue-600)', () => {
  const files = componentFiles();
  assert.ok(files.length > 0, 'no source of FileViewer or FileDropzone was found');
  const literal = /(?<![\w&#])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|oklch)\(/i;
  const palette = /\b(?:bg|text|border|ring|fill|stroke|outline|from|via|to|divide|accent|caret|decoration|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)\b/;
  assert.deepEqual(eachLine(files, literal), [], 'literal colours (К12: „няма ... буквални цветове“)');
  assert.deepEqual(eachLine(files, palette), [], 'palette colours instead of theme tokens (К12)');
});

test('К12: the two components use the atoms of shared/ui: no raw <button>, <input>, <select> or <textarea>', () => {
  const files = componentFiles();
  assert.ok(files.length > 0, 'no source of FileViewer or FileDropzone was found');
  assert.deepEqual(eachLine(files, /<(button|input|select|textarea)\b/), [], 'a raw browser control (К12: „само от атомите в shared/ui“)');
});

test('К12: the two components import nothing from entities, features, screens, shared/api, @radix-ui or @invoicely', () => {
  const files = componentFiles();
  assert.ok(files.length > 0, 'no source of FileViewer or FileDropzone was found');
  // Agent notes: „Компонентите не внасят нищо от entities, features и shared/api“; ADR-001 §2: shared не импортира нищо над себе си.
  const banned = /(?:from|import)\s*\(?\s*['"](?:[./@]*\/)?(?:[^'"]*\/)?(?:entities|features|screens|routes|app|api)(?:\/|['"])|['"]@radix-ui\/|['"]@invoicely\//;
  assert.deepEqual(eachLine(files, banned), [], 'a forbidden import');
});

test('К12: the texts are in texts.ts: no Cyrillic text in the code of the two components', () => {
  const files = componentFiles();
  assert.ok(files.length > 0, 'no source of FileViewer or FileDropzone was found');
  assert.deepEqual(eachLine(files, /[Ѐ-ӿ]/), [], 'Bulgarian text outside texts.ts (К12: „Текстовете са в texts.ts“; ADR-001 §14)');
});

test('К12: the fixed texts of the task are in a texts.ts of shared/components', () => {
  const texts = sources(componentsDir)
    .filter((p) => /(^|[/\\])texts\.ts$/.test(p))
    .map((p) => readFileSync(p, 'utf8'))
    .join('\n');
  const fixed = [
    'По ширина', '100%', 'По-голямо', 'По-малко', 'Завърти', 'Предишна', 'Следваща', 'Свали оригинала', 'Няма файл', // "Какво правим": FileViewer
    'Файлът не се зареди', 'Опитай пак', // К5, К6
    'Пусни файлове тук или избери от компютъра', 'Избери файлове', 'Снимай документ', // "Какво правим": FileDropzone
    'Форматът не се поддържа. Качи PDF, JPG или PNG.', 'Файлът е празен.', // "Какво правим": текстовете за отказ
  ];
  const missing = fixed.filter((t) => !new RegExp(`(['"\`])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`).test(texts));
  assert.deepEqual(missing, [], 'texts missing from texts.ts');
});

test('К12: ESLint (the rules of INV-100: arbitrary values, style, texts in JSX) passes on the two components', { timeout: 300_000 }, () => {
  const files = componentFiles();
  assert.ok(files.length > 0, 'no source of FileViewer or FileDropzone was found');
  const r = spawnSync('pnpm', ['exec', 'eslint', '--format', 'json', ...files.map(rel)], {
    cwd: root,
    encoding: 'utf8',
    timeout: 280_000,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  let results;
  try {
    results = JSON.parse(r.stdout);
  } catch {
    assert.fail(`eslint did not print JSON (exit ${r.status}):\n${r.stdout}\n${r.stderr}`);
  }
  const errors = results.flatMap((x) => x.messages.filter((m) => m.severity === 2).map((m) => `${rel(x.filePath)}:${m.line}: ${m.ruleId}: ${m.message}`));
  assert.deepEqual(errors, []); // К12; "Готово е": „pnpm lint минава с правилата от INV-100“
});
