// INV-104 "Договор: основата на M3 — изброимите стойности на документите и зависимостите": К1–К10.
// К10 allows changes only in packages/shared/**, apps/web/src/shared/api/generated/**, the package.json files of web
// and api, pnpm-lock.yaml and README.md, so the repo-level checks (К7–К10) are here and not in e2e/.
//
// Contract this test assumes (the task names the enums, the schemas and the codes, not the export names of the
// schemas; say so in the PR if it differs, and the test author decides):
// - `@invoicely/shared` (packages/shared/src/index.ts) exports the eight enums of "Какво правим" т. 1 as arrays of
//   strings, in the order of the task's table: DOCUMENT_KINDS (the one of INV-115, with `receipt` added),
//   DOCUMENT_DIRECTIONS, DOCUMENT_SOURCES, EXTRACTION_STATES, FIELD_SOURCES, VERIFIED_BY, FINDING_SEVERITIES,
//   CATEGORY_GROUPS.
// - The schemas of т. 2 follow the naming of the package (`fxRateSchema`, `apiErrorSchema`): `fieldSourceSchema`
//   (FieldSource), `fieldSourcesSchema` (FieldSources) and `findingCountsSchema` (FindingCounts), zod schemas.
// - ERROR_CODES (packages/shared/src/api/errors.ts) gets the five codes of т. 3.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import {
  CATEGORY_GROUPS,
  DOCUMENT_DIRECTIONS,
  DOCUMENT_KINDS,
  DOCUMENT_SOURCES,
  ERROR_CODES,
  EXTRACTION_STATES,
  FIELD_SOURCES,
  FINDING_SEVERITIES,
  VERIFIED_BY,
  fieldSourceSchema,
  fieldSourcesSchema,
  findingCountsSchema,
} from './index.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sharedSrc = join(root, 'packages/shared/src');
const readText = (rel: string) => readFileSync(join(root, rel), 'utf8');

function run(cmd: string, args: string[], cwd = root): { status: number | null; output: string } {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: process.env, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, output: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function git(args: string[]): string | null {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.trim() : null;
}

function mainBase(): string | null {
  return ['origin/main', 'main'].map((ref) => git(['merge-base', 'HEAD', ref])).find((b) => b) ?? null;
}

// Yoan's rule of 01.12.2026 for the branch checks (К7, К10): on the branch of INV-104 a missing origin/main is fetched
// once with `git fetch --no-tags origin main`; when it is still missing, the check fails instead of being skipped.
function mainBaseOrFetch(criterion: string): string {
  let base = mainBase();
  if (!base) {
    git(['fetch', '--no-tags', 'origin', 'main']);
    base = mainBase();
  }
  if (!base) throw new Error(`${criterion}: няма origin/main за сравнение след git fetch --no-tags origin main`);
  return base;
}

const ONLY_INV_104 = 'важи само на клона на INV-104'; // Yoan, 01.12.2026
const isInv104 = () => /^inv-104-/i.test(branchName());

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else out.push(p);
  }
  return out;
}

// The source files of packages/shared/src, without tests.
function sharedSources(): { file: string; text: string }[] {
  return filesUnder(sharedSrc)
    .filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f))
    .map((file) => ({ file, text: readFileSync(file, 'utf8') }));
}

// Every array literal without nested brackets in the sources of packages/shared, as its quoted strings.
function arrayLiterals(): { file: string; values: string[] }[] {
  const out: { file: string; values: string[] }[] = [];
  for (const { file, text } of sharedSources()) {
    for (const m of text.matchAll(/\[([^[\]]*)\]/g)) {
      const values = [...(m[1] ?? '').matchAll(/['"`]([^'"`]+)['"`]/g)].map((v) => v[1] ?? '');
      if (values.length > 0) out.push({ file: file.slice(root.length + 1), values });
    }
  }
  return out;
}

const duplicates = (xs: readonly string[]) => xs.filter((x, i) => xs.indexOf(x) !== i);

// ---------------------------------------------------------------------------------------------------------------
// К1

// INV-115 (packages/shared/src/enums.ts on main): the seven kinds of a document before this task.
const INV_115_KINDS = [
  'invoice',
  'debit_note',
  'credit_note',
  'protocol_117',
  'sales_report',
  'customs_declaration',
  'other',
];

describe('К1: DOCUMENT_KINDS has the kinds of INV-115 and receipt, in one array', () => {
  test('К1: DOCUMENT_KINDS has the seven kinds of INV-115 and receipt, without repeats', () => {
    expect([...DOCUMENT_KINDS].sort()).toEqual([...INV_115_KINDS, 'receipt'].sort()); // К1, "Какво правим" т. 1
    expect(duplicates(DOCUMENT_KINDS)).toEqual([]); // К1 "без повторения"
  });

  test('К1: receipt is in the same array as the kinds of INV-115, not in a second list', () => {
    // К1 "двата списъка не са два отделни масива": one array literal in packages/shared has `receipt`, and it is the
    // one with the kinds of INV-115.
    const withReceipt = arrayLiterals().filter((a) => a.values.includes('receipt'));
    expect(withReceipt.map((a) => a.file)).toHaveLength(1); // К1
    expect(withReceipt[0]?.values).toEqual(expect.arrayContaining(INV_115_KINDS)); // К1
    const withCustoms = arrayLiterals().filter((a) => a.values.includes('customs_declaration'));
    expect(withCustoms.map((a) => a.file)).toHaveLength(1); // К1: no second array of the kinds
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К2

describe('К2: the other seven enums have exactly the values of the task', () => {
  // "Какво правим" т. 1, the table of the task, in its order.
  const cases: [string, readonly string[], string[]][] = [
    ['DOCUMENT_DIRECTIONS', DOCUMENT_DIRECTIONS, ['incoming', 'outgoing']],
    ['DOCUMENT_SOURCES', DOCUMENT_SOURCES, ['upload', 'issued', 'import']],
    [
      'EXTRACTION_STATES',
      EXTRACTION_STATES,
      ['queued', 'running', 'done', 'failed', 'skipped_limit', 'off', 'none'],
    ],
    ['FIELD_SOURCES', FIELD_SOURCES, ['ai', 'rule', 'memory', 'import', 'human']],
    [
      'VERIFIED_BY',
      VERIFIED_BY,
      ['sums_match', 'eik_checksum', 'vies_valid', 'known_counterparty', 'buyer_is_company'],
    ],
    ['FINDING_SEVERITIES', FINDING_SEVERITIES, ['blocking', 'critical', 'warning', 'info']],
    ['CATEGORY_GROUPS', CATEGORY_GROUPS, ['expense', 'income', 'movement']],
  ];
  for (const [name, actual, expected] of cases) {
    test(`К2: ${name} is exactly ${expected.join(', ')}`, () => {
      expect([...actual], name).toEqual(expected); // К2, "Какво правим" т. 1
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// К3

test('К3: packages/shared has one list of the four finding severities, FINDING_SEVERITIES', () => {
  // К3: if a list of blocking, critical, warning, info already exists, no second one is added. On main (INV-84 not
  // merged) there is none, so after this task there is exactly one, and it is FINDING_SEVERITIES.
  const severities = ['blocking', 'critical', 'warning', 'info']; // К3, ADR-003 §17
  const lists = arrayLiterals().filter((a) => severities.every((s) => a.values.includes(s)));
  expect(lists.map((a) => a.file)).toHaveLength(1); // К3
  const declared = sharedSources().filter(({ text }) => /export const FINDING_SEVERITIES\s*=/.test(text));
  expect(declared.map((d) => d.file)).toHaveLength(1); // К3
  expect([...FINDING_SEVERITIES]).toEqual(severities); // К3
});

// ---------------------------------------------------------------------------------------------------------------
// К4

describe('К4: the schema FieldSource', () => {
  // К4: the object of the criterion.
  const valid = { source: 'ai', extractionId: '0193a2c4-0000-7000-8000-000000000001', verifiedBy: ['sums_match'] };

  test('К4: { source: "ai", extractionId, verifiedBy: ["sums_match"] } passes', () => {
    const r = fieldSourceSchema.safeParse(valid);
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true); // К4 "минава"
  });

  test('К4: source "model" does not pass', () => {
    expect(fieldSourceSchema.safeParse({ ...valid, source: 'model' }).success).toBe(false); // К4 "не минава"
  });

  test('К4: verifiedBy with "percent" does not pass', () => {
    expect(fieldSourceSchema.safeParse({ ...valid, verifiedBy: ['percent'] }).success).toBe(false); // К4
  });

  test('К4: FieldSources maps a field name to a FieldSource and rejects a wrong source', () => {
    // "Какво правим" т. 2: FieldSources is a map from the name of a field to FieldSource (ADR-003 §6).
    const ok = fieldSourcesSchema.safeParse({ vatNumber: valid, number: { source: 'human', verifiedBy: [] } });
    expect(ok.success, JSON.stringify(ok.error?.issues)).toBe(true); // т. 2
    expect(fieldSourcesSchema.safeParse({ vatNumber: { ...valid, source: 'model' } }).success).toBe(false); // К4
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К5

describe('К5: the schema FindingCounts', () => {
  test('К5: { blocking: 1, critical: 0, warning: 2 } passes', () => {
    const r = findingCountsSchema.safeParse({ blocking: 1, critical: 0, warning: 2 }); // К5
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true); // К5 "минава"
  });

  for (const field of ['blocking', 'critical', 'warning'] as const) {
    test(`К5: a negative or a fractional ${field} does not pass`, () => {
      const base = { blocking: 1, critical: 0, warning: 2 };
      expect(findingCountsSchema.safeParse({ ...base, [field]: -1 }).success).toBe(false); // К5 "отрицателно"
      expect(findingCountsSchema.safeParse({ ...base, [field]: 1.5 }).success).toBe(false); // К5 "дробно"
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// К6

test('К6: ERROR_CODES has the five M3 codes, each once', () => {
  // "Какво правим" т. 3.
  const m3 = ['DOCUMENT_HAS_BLOCKING_FINDING', 'EXTRACTION_IN_PROGRESS', 'DOCUMENT_VOID', 'AI_LIMIT_REACHED', 'AI_OFF'];
  const codes: readonly string[] = ERROR_CODES;
  for (const code of m3) {
    expect(codes.filter((c) => c === code), code).toHaveLength(1); // К6 "всеки веднъж"
  }
  expect(duplicates(codes)).toEqual([]); // К6
});

// ---------------------------------------------------------------------------------------------------------------
// К7

describe('К7: the contract is current and has no new route', () => {
  test('К7: pnpm contract:check passes: openapi.json and generated/ are current', () => {
    const check = run('pnpm', ['contract:check']);
    expect(check.status, check.output).toBe(0); // К7
  }, 300_000);

  test('К7: openapi.json has the same routes (paths and methods) as on main', (ctx) => {
    // "Нов маршрут тук няма" is the rule of the INV-104 branch only, as К10 below; later "Договор" tasks add routes by
    // their own criteria (INV-116 К1; INV-133 К1, К4, К5), so on their branches this comparison does not apply. The
    // guard follows Yoan's rule of 01.12.2026: the branch name starts with inv-104-, the skip gives its reason.
    if (!isInv104()) {
      ctx.skip(ONLY_INV_104);
      return;
    }
    const base = mainBaseOrFetch('К7');
    const before = git(['show', `${base}:packages/shared/openapi.json`]);
    if (before === null) throw new Error('К7: в main няма packages/shared/openapi.json');
    const routesOf = (text: string): string[] => {
      const doc = JSON.parse(text) as { paths?: Record<string, Record<string, unknown>> };
      return Object.entries(doc.paths ?? {})
        .flatMap(([path, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${path}`))
        .sort();
    };
    expect(routesOf(readText('packages/shared/openapi.json'))).toEqual(routesOf(before)); // К7 "нов маршрут тук няма"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К8

// "Какво правим" т. 4: the dependency, the package and the section of its package.json.
const DEPENDENCIES = [
  { name: 'pdfjs-dist', dir: 'apps/web', section: 'dependencies' },
  { name: '@anthropic-ai/sdk', dir: 'apps/api', section: 'dependencies' },
  { name: '@napi-rs/canvas', dir: 'apps/api', section: 'devDependencies' }, // "api, dev"
] as const;

// The block of `section` of the importer `dir` in pnpm-lock.yaml.
function lockSection(dir: string, section: string): string {
  const lines = readText('pnpm-lock.yaml').split('\n');
  const start = lines.findIndex((l) => l === `  ${dir}:`);
  if (start === -1) return '';
  let end = lines.findIndex((l, i) => i > start && /^ {0,2}\S/.test(l));
  if (end === -1) end = lines.length;
  const importer = lines.slice(start + 1, end);
  const at = importer.findIndex((l) => l === `    ${section}:`);
  if (at === -1) return '';
  let stop = importer.findIndex((l, i) => i > at && /^ {0,4}\S/.test(l));
  if (stop === -1) stop = importer.length;
  return importer.slice(at + 1, stop).join('\n');
}

let builds: Record<string, { status: number | null; output: string }> | null = null;
// The build runs with NODE_ENV=production, as `pnpm --filter ... build` from a shell: vitest sets NODE_ENV=test, and a
// child that inherits it builds the development React into the bundle (about 70 KB more with gzip than the real build).
function buildOnce(filter: '@invoicely/web' | '@invoicely/api') {
  builds ??= {};
  builds[filter] ??= (() => {
    const r = spawnSync('pnpm', ['--filter', filter, 'build'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'production' },
      maxBuffer: 64 * 1024 * 1024,
    });
    return { status: r.status, output: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  })();
  return builds[filter];
}

describe('К8: the three M3 dependencies are in their package and both apps build', () => {
  for (const dep of DEPENDENCIES) {
    test(`К8: ${dep.name} is in ${dep.section} of ${dep.dir}/package.json, in pnpm-lock.yaml and installed`, () => {
      const pkg = JSON.parse(readText(`${dep.dir}/package.json`)) as Record<string, Record<string, string> | undefined>;
      expect(Object.keys(pkg[dep.section] ?? {}), `${dep.dir} ${dep.section}`).toContain(dep.name); // К8
      const quoted = dep.name.startsWith('@') ? `'${dep.name}':` : `${dep.name}:`;
      expect(lockSection(dep.dir, dep.section), `pnpm-lock.yaml ${dep.dir} ${dep.section}`).toContain(
        `      ${quoted}`,
      ); // К8 "pnpm install --frozen-lockfile"
      expect(existsSync(join(root, dep.dir, 'node_modules', dep.name, 'package.json')), `${dep.name} installed`).toBe(
        true,
      ); // К8 "инсталирани в посочения пакет"
    });
  }

  test('К8: no other package.json gets the three dependencies', () => {
    for (const rel of ['package.json', 'packages/shared/package.json', 'packages/domain/package.json', 'packages/db/package.json']) {
      if (!existsSync(join(root, rel))) continue;
      const text = readText(rel);
      for (const dep of DEPENDENCIES) expect(text, `${rel} has ${dep.name}`).not.toContain(`"${dep.name}"`); // К8
    }
    const web = readText('apps/web/package.json');
    expect(web).not.toContain('"@anthropic-ai/sdk"'); // К8: the Claude client is api only (ADR-002 §7)
  });

  test('К8: pnpm --filter @invoicely/web build passes', () => {
    const r = buildOnce('@invoicely/web');
    expect(r.status, r.output).toBe(0); // К8
  }, 600_000);

  test('К8: pnpm --filter @invoicely/api build passes', () => {
    const r = buildOnce('@invoicely/api');
    expect(r.status, r.output).toBe(0); // К8
  }, 600_000);
});

// ---------------------------------------------------------------------------------------------------------------
// К9

// The files index.html loads at start: the entry scripts, the modulepreloads and the styles.
function initialFiles(dist: string): string[] {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const refs = [
    ...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g),
    ...html.matchAll(/<link[^>]*\shref="([^"]+\.(?:js|mjs|css))"/g),
  ].map((m) => m[1] ?? '');
  return [...new Set(refs)].filter((r) => !/^https?:/.test(r)).map((r) => join(dist, r.replace(/^\//, '')));
}

// Signs of pdf.js in a built file.
const PDFJS_SIGNS = /pdfjs-dist|GlobalWorkerOptions|PDFDocumentProxy|pdf\.worker/;

// ADR-001 §15: the initial load (shell, login, dashboard) is at most 200 KB of JavaScript with gzip.
const INITIAL_BUDGET_BYTES = 200 * 1024;

describe('К9: pdfjs-dist is not in the initial load of web', () => {
  test('К9: pdfjs-dist is a dependency of web, and the built initial files have no pdf.js and stay in budget', () => {
    expect(existsSync(join(root, 'apps/web/node_modules/pdfjs-dist/package.json')), 'pdfjs-dist installed in web').toBe(
      true,
    ); // К9 needs К8: the check means something only once pdfjs-dist is in web
    const r = buildOnce('@invoicely/web');
    expect(r.status, r.output).toBe(0);
    const dist = join(root, 'apps/web/dist');
    const initial = initialFiles(dist);
    expect(initial.length, 'index.html loads no file').toBeGreaterThan(0);
    for (const f of initial) {
      expect(PDFJS_SIGNS.test(readFileSync(f, 'utf8')), `${f} has pdf.js`).toBe(false); // К9 "не е в началното"
    }
    const gzipped = initial
      .filter((f) => /\.m?js$/.test(f))
      .reduce((sum, f) => sum + gzipSync(readFileSync(f)).length, 0);
    expect(gzipped, 'initial JavaScript, gzip').toBeLessThanOrEqual(INITIAL_BUDGET_BYTES); // К9, ADR-001 §15
  }, 600_000);
});

// ---------------------------------------------------------------------------------------------------------------
// К10

// К10: "промени има само в packages/shared/**, apps/web/src/shared/api/generated/**, package.json файловете на web и
// api, pnpm-lock.yaml и README.md".
const ALLOWED = [
  /^packages\/shared\//,
  /^apps\/web\/src\/shared\/api\/generated\//,
  /^apps\/web\/package\.json$/,
  /^apps\/api\/package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^README\.md$/,
];

// The branch of this checkout: in CI the head of the PR, locally the checked-out branch.
function branchName(): string {
  return process.env.GITHUB_HEAD_REF || git(['rev-parse', '--abbrev-ref', 'HEAD']) || '';
}

test('К10: every file changed against main is in the paths the task allows', (ctx) => {
  // The rule is for the branch of INV-104; on main the diff is empty, and later branches have their own lists.
  if (!isInv104()) {
    ctx.skip(ONLY_INV_104);
    return;
  }
  const base = mainBaseOrFetch('К10');
  const changed = (git(['diff', '--name-only', base]) ?? '').split('\n').filter((f) => f !== '');
  const untracked = (git(['ls-files', '--others', '--exclude-standard']) ?? '').split('\n').filter((f) => f !== '');
  const outside = [...changed, ...untracked].filter((f) => !ALLOWED.some((re) => re.test(f)));
  expect(outside).toEqual([]); // К10
});
