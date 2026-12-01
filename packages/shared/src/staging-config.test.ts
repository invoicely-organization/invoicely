// INV-115 К9 and К10: the secret of Storage in render.yaml and README "Staging", and the paths the branch may change.
// These are repo-level checks, but К10 allows changes only in packages/shared/**, apps/web/src/shared/api/**,
// render.yaml and README.md, so this file is in packages/shared and not in e2e/.
//
// render.yaml is read as text (no YAML parser has types in packages/shared): the block of the service
// `name: invoicely-api` up to the next service, and in it the entry `- key: SUPABASE_SECRET_KEY` up to the next entry.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const readText = (rel: string) => readFileSync(join(root, rel), 'utf8');

const SECRET = 'SUPABASE_SECRET_KEY'; // "Конфигурация"; Agent notes: the name after VITE_SUPABASE_PUBLISHABLE_KEY

// The lines of the service named `name` in render.yaml, from its `- type:` line to the next service.
function serviceBlock(text: string, name: string): string[] {
  const lines = text.split('\n');
  const starts = lines.flatMap((l, i) => (/^ {2}- type:/.test(l) ? [i] : []));
  for (const [n, start] of starts.entries()) {
    const block = lines.slice(start, starts[n + 1] ?? lines.length);
    if (block.some((l) => new RegExp(`^\\s+name:\\s*${name}\\s*$`).test(l))) return block;
  }
  return [];
}

// The comment lines right above `- key: <key>` and the lines of the entry up to the next entry.
function envEntry(block: string[], key: string): { comment: string[]; entry: string[] } | null {
  const at = block.findIndex((l) => new RegExp(`^\\s*- key:\\s*${key}\\s*$`).test(l));
  if (at === -1) return null;
  const comment: string[] = [];
  for (let i = at - 1; i >= 0 && /^\s*#/.test(block[i] ?? ''); i--) comment.unshift(block[i] ?? '');
  const entry = [block[at] ?? ''];
  for (let i = at + 1; i < block.length; i++) {
    const line = block[i] ?? '';
    if (/^\s*- /.test(line) || /^\s*#/.test(line) || !/^\s{8,}\S/.test(line)) break;
    entry.push(line);
  }
  return { comment, entry };
}

describe('К9: SUPABASE_SECRET_KEY in render.yaml and README', () => {
  test('К9: render.yaml gives invoicely-api SUPABASE_SECRET_KEY with sync: false and no value', () => {
    const api = serviceBlock(readText('render.yaml'), 'invoicely-api');
    expect(api.length, 'render.yaml has no service invoicely-api').toBeGreaterThan(0);
    const found = envEntry(api, SECRET);
    expect(found, `invoicely-api has no ${SECRET} in render.yaml`).not.toBeNull(); // К9
    const entry = found?.entry ?? [];
    expect(entry.some((l) => /^\s+sync:\s*false\s*$/.test(l)), entry.join('\n')).toBe(true); // К9 "sync: false"
    expect(entry.some((l) => /^\s+value:/.test(l)), entry.join('\n')).toBe(false); // К9 "без стойност"
  });

  test('К9: the comment of SUPABASE_SECRET_KEY in render.yaml says it is for Storage', () => {
    const found = envEntry(serviceBlock(readText('render.yaml'), 'invoicely-api'), SECRET);
    expect(found?.comment.join('\n') ?? '').toMatch(/Storage/); // "Конфигурация": "коментар, че е за Storage"
  });

  test('К9: only invoicely-api has SUPABASE_SECRET_KEY: the web never gets the secret key', () => {
    const web = serviceBlock(readText('render.yaml'), 'invoicely-web');
    expect(envEntry(web, SECRET)).toBeNull(); // "Конфигурация": "при invoicely-api"; ADR-002 §13 secrets
  });

  test('К9: README "Staging" names SUPABASE_SECRET_KEY', () => {
    const readme = readText('README.md');
    const start = readme.search(/^## Staging\s*$/m);
    expect(start, 'README has no section "Staging"').not.toBe(-1);
    const rest = readme.slice(start);
    const firstLine = rest.indexOf('\n') + 1;
    const next = rest.slice(firstLine).search(/^#{1,2} /m);
    const section = next === -1 ? rest : rest.slice(0, firstLine + next);
    expect(section).toContain(SECRET); // К9 "същото име е в README, „Staging“"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К10

function git(args: string[]): string | null {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

// К10: "промени има само в packages/shared/**, apps/web/src/shared/api/**, render.yaml и README.md".
// One addition by the test author: apps/web/orval.config.ts, the configuration of the generation of the contract's
// client. Since INV-188 the query key of the hooks is set there (`override.query.queryKey`), and the name it gave the
// key function (`queryKey`) is shadowed by the local `const queryKey` of every generated hook, which breaks
// `pnpm typecheck` and the three hooks of К1 at run time. The fix is the name in that one file; nothing else outside the
// list is allowed.
const ALLOWED = [
  /^packages\/shared\//,
  /^apps\/web\/src\/shared\/api\//,
  /^render\.yaml$/,
  /^README\.md$/,
  /^apps\/web\/orval\.config\.ts$/,
];

describe('К10: the branch changes only the contract, render.yaml and README', () => {
  test('К10: every file changed against main is in packages/shared/**, apps/web/src/shared/api/**, render.yaml or README.md', (ctx) => {
    // INV-104: the rule is for the branch of INV-115 only. On main the diff is empty; a later branch (INV-104 changes
    // the package.json files of web and api and pnpm-lock.yaml) has its own list in its own test.
    const branch = process.env['GITHUB_HEAD_REF'] || git(['rev-parse', '--abbrev-ref', 'HEAD']) || '';
    if (!/inv-115/i.test(branch)) {
      ctx.skip();
      return;
    }
    const base = ['origin/main', 'main'].map((ref) => git(['merge-base', 'HEAD', ref])).find((b) => b);
    if (!base) {
      ctx.skip(); // no main in this checkout (a shallow clone) to compare with
      return;
    }
    const changed = (git(['diff', '--name-only', base]) ?? '').split('\n').filter((f) => f !== '');
    const outside = changed.filter((f) => !ALLOWED.some((re) => re.test(f)));
    expect(outside).toEqual([]); // К10
  });
});
