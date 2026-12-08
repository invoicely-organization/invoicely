// INV-215 К14: "всеки цвят, отстояние, радиус, размер на текст и сянка идва от токен на темата (theme.css): в тях няма
// произволни стойности на Tailwind ([...]), inline style и буквални цветове". The components of components are exempt
// from the ESLint rule of INV-100 (the shadcn files there may use var(--radix-…)), so this test reads the four files
// of INV-215 itself. "Какво правим": each component is its own file in apps/web/src/components with its story next to it.
//
// Contract this test assumes: the files are filter-chip.tsx, segmented.tsx, search-field.tsx and popover.tsx (kebab-case,
// ADR-001 §19), each with <name>.stories.tsx next to it; the classes are written out in string literals (cn, cva,
// className), as in button.tsx; the theme is apps/web/src/components/theme.css.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ui = join(root, 'apps/web/src/components');
const COMPONENTS = { FilterChip: 'filter-chip', Segmented: 'segmented', SearchField: 'search-field', Popover: 'popover' };

// The names the theme gives: colours (bg-primary), text sizes (text-sm), radii (rounded-2xl), shadows (shadow-lg),
// inset rings (inset-shadow-line) and widths (max-w-popover), from `--<namespace>-<name>:` in theme.css.
function themeNames() {
  const css = readFileSync(join(ui, 'theme.css'), 'utf8');
  const names = (ns) => new Set([...css.matchAll(new RegExp(`--${ns}-([a-z0-9-]+)\\s*:`, 'g'))].map((m) => m[1]));
  return {
    color: names('color'),
    text: new Set([...names('text')].filter((n) => !n.includes('--'))),
    radius: names('radius'),
    shadow: names('shadow'),
    insetShadow: names('inset-shadow'),
    container: names('container'),
  };
}

const PALETTE = /^(white|black|(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})$/;
const NUMBER = /^\d+(\.\d+)?$|^px$/;
// Words after a prefix that are not a value of the theme (text-left, bg-transparent, ring-2, border-t, rounded-full).
const KEYWORDS = {
  bg: ['transparent', 'inherit', 'current', 'none', 'hot'],
  text: ['left', 'center', 'right', 'start', 'end', 'justify', 'inherit', 'current', 'transparent', 'nowrap', 'wrap', 'balance', 'pretty', 'ellipsis', 'clip'],
  border: ['t', 'b', 'l', 'r', 'x', 'y', 's', 'e', 'solid', 'dashed', 'dotted', 'none', 'collapse', 'separate', 'transparent', 'current'],
  ring: ['inset'],
  'ring-offset': [],
  outline: ['none', 'hidden', 'solid', 'dashed', 'dotted', 'offset'],
  shadow: ['none'],
  'inset-shadow': ['none'],
  rounded: ['full', 'none'],
};

// Every problem of К14 in `code`, one line each; [] when the file keeps the rule.
function problems(code, theme) {
  const out = [];
  const noComments = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  if (/\bstyle\s*=\s*\{/.test(noComments)) out.push('inline style (style={…})');
  for (const m of noComments.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|oklch|oklab|hwb)\(/g)) out.push(`literal colour ${m[0]}`);
  const strings = [...noComments.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '');
  for (const cls of strings.flatMap((s) => s.split(/\s+/)).filter(Boolean)) {
    if (cls.includes('[') || /[\w-]-\(/.test(cls)) {
      out.push(`arbitrary value ${cls}`);
      continue;
    }
    const base = cls.split(':').at(-1).replace(/^!/, '').replace(/\/\d+$/, '');
    const m = /^(bg|text|border(?:-[trblxyse])?|ring-offset|ring|outline|shadow|inset-shadow|rounded(?:-[trblse]{1,2})?|fill|stroke|decoration|placeholder|caret|accent)-(.+)$/.exec(base);
    if (!m) continue;
    const prefix = m[1].replace(/^(border|rounded)-.*$/, '$1');
    const value = m[2];
    if (PALETTE.test(value)) {
      out.push(`colour of the Tailwind palette ${cls}`);
      continue;
    }
    if (NUMBER.test(value) || (KEYWORDS[prefix] ?? []).includes(value)) continue;
    const ok = {
      text: theme.text.has(value) || theme.color.has(value),
      rounded: theme.radius.has(value),
      shadow: theme.shadow.has(value),
      'inset-shadow': theme.insetShadow.has(value),
    }[prefix] ?? theme.color.has(value);
    if (!ok) out.push(`${cls} is not a token of theme.css`);
  }
  return out;
}

describe('К14: the four components take every value from the theme', () => {
  const theme = themeNames();

  test('К14: the check finds an arbitrary value, an inline style and a literal colour, and passes the classes of the theme', () => {
    const bad = [
      ['<b className="w-[13px]" />', 'arbitrary value w-[13px]'],
      ['cn("max-h-(--radix-x)")', 'arbitrary value max-h-(--radix-x)'],
      ['<b style={{ gap: 8 }} />', 'inline style (style={…})'],
      ['const c = "#c4511a";', 'literal colour #c4511a'],
      ['<b className="bg-white" />', 'colour of the Tailwind palette bg-white'],
      ['<b className="hover:text-gray-500" />', 'colour of the Tailwind palette hover:text-gray-500'],
      ['<b className="rounded-5xl" />', 'rounded-5xl is not a token of theme.css'],
      ['<b className="shadow-md" />', 'shadow-md is not a token of theme.css'],
      ['<b className="text-giant" />', 'text-giant is not a token of theme.css'],
    ];
    for (const [code, line] of bad) assert.deepEqual(problems(code, theme), [line], code);
    const good =
      '<b className="flex h-10 gap-1.5 rounded-full bg-background px-3.5 text-sm text-muted-foreground shadow-lg inset-shadow-line ring-2 ring-ring rounded-2xl aria-pressed:bg-inverse md:text-base" />';
    assert.deepEqual(problems(good, theme), []);
  });

  for (const [name, file] of Object.entries(COMPONENTS)) {
    test(`К14: ${file}.tsx (${name}) has no arbitrary value, no inline style, no literal colour, only tokens of the theme`, () => {
      const path = join(ui, `${file}.tsx`);
      assert.ok(existsSync(path), `apps/web/src/components/${file}.tsx is missing`);
      const code = readFileSync(path, 'utf8');
      assert.match(code, new RegExp(`export\\s*\\{[^}]*\\b${name}\\b|export\\s+function\\s+${name}\\b`), `${file}.tsx does not export ${name}`);
      assert.deepEqual(problems(code, theme), []); // К14
    });

    test(`К14: ${name} has its story next to it, under the title "components/${name}", kept by the same rule`, () => {
      const path = join(ui, `${file}.stories.tsx`);
      assert.ok(existsSync(path), `apps/web/src/components/${file}.stories.tsx is missing`);
      const code = readFileSync(path, 'utf8');
      assert.match(code, new RegExp(`title:\\s*'components/${name}'`));
      assert.deepEqual(problems(code, theme), []);
    });
  }
});
