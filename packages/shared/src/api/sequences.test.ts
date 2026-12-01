// INV-160 "Договор: номерация (поредици и начален номер)": the registry, the schemas and the error codes of
// packages/shared. К1 (registry, openapi.json, generated hooks), К2 (the request schema), К3 (the response schema), К7
// (ERROR_CODES), К8 (the params schema), К9 (the paths the branch changes). The mocks (К4, К5, К6) and the query key of
// the generated hook are tested in apps/web/src/shared/api/mocks/sequences.test.ts.
//
// Contract this test assumes (the task names the routes, the fields and the texts, not every shape; say so in the PR
// if it differs, and the test author decides):
// - The two routes are records of `routes` (INV-106 registry), found by method and path without /api/v1:
//     GET   /companies/{companyId}/sequences
//     PATCH /companies/{companyId}/sequences/{kind}
//   The PATCH body is the request schema (`route.body`), the PATCH params are the params schema (`route.params`).
// - The answer of GET is a list `{ items, nextCursor }` (ADR-002 §8 "Списъци"; `listOf` of primitives.ts); the answer
//   of PATCH is one sequence (the task: "връща поредицата").
// - The module of both routes is `invoicing` (ADR-011: invoicing owns `number_sequences`); PATCH asks for no
//   Idempotency-Key (ADR-002 §8: the key is for POST; a PATCH sends `version`).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import { SEQUENCE_KINDS } from '../index.ts';
import { ERROR_CODES, ERROR_STATUS } from './errors.ts';
import type { ApiRoute } from './route.ts';
import { routes } from './routes.ts';

const LIST_PATH = '/companies/{companyId}/sequences'; // "Маршрути": GET /sequences
const SET_START_PATH = '/companies/{companyId}/sequences/{kind}'; // "Маршрути": PATCH /sequences/{kind}

// "Текстовете на грешките": "празно, не е цифри, 0 или над 10 цифри".
const NUMBER_MESSAGE = 'Номерът е от 1 до 10 цифри и е по-голям от 0';

// A made-up company (UUID v7, ADR-002 §8).
const COMPANY_ID = '0193d4f1-2b3c-7d4e-8f5a-6b7c8d9e0f1a';

function registryRoute(method: ApiRoute['method'], path: string): ApiRoute {
  const found = routes.find((r) => r.method === method && r.path === path);
  if (found === undefined) {
    throw new Error(`no ${method} ${path} in the registry; routes: ${routes.map((r) => `${r.method} ${r.path}`).join(', ')}`);
  }
  return found;
}

const listRoute = () => registryRoute('GET', LIST_PATH);
const setStartRoute = () => registryRoute('PATCH', SET_START_PATH);

function bodySchema(): z.ZodType {
  const body = setStartRoute().body;
  if (body === undefined) throw new Error('PATCH /sequences/{kind} has no body schema');
  return body;
}

function paramsSchema(): z.ZodType {
  const params = setStartRoute().params;
  if (params === undefined) throw new Error('PATCH /sequences/{kind} has no params schema');
  return params;
}

// The messages of the issues of the field `startNumber`.
function startNumberMessages(value: unknown): string[] {
  const result = bodySchema().safeParse({ startNumber: value, version: 1 });
  if (result.success) return [];
  return result.error.issues.filter((i) => i.path[0] === 'startNumber').map((i) => i.message);
}

// The example of "Поредицата в отговора", after the start number is set ("suggestedStartNumber ... null, след като е
// зададен").
const SET_SEQUENCE = {
  kind: 'invoice',
  startNumberSetAt: '2026-12-01T08:05:00Z',
  lastNumber: '0000000151',
  nextNumber: '0000000152',
  suggestedStartNumber: null,
  version: 1,
};

// A sequence of a company with no number set (К4).
const UNSET_SEQUENCE = {
  kind: 'invoice',
  startNumberSetAt: null,
  lastNumber: null,
  nextNumber: null,
  suggestedStartNumber: '0000000001',
  version: 1,
};

const list = (items: unknown[]) => ({ items, nextCursor: null });

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const generatedDir = join(repoRoot, 'apps/web/src/shared/api/generated');

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// К1

describe('К1: the two routes in the registry, openapi.json and the generated hooks', () => {
  test('К1: GET /sequences is a read route without Idempotency-Key', () => {
    const r = listRoute();
    expect(r.access).toBe('read'); // "Маршрути": GET
    expect(r.idempotencyKey).toBe(false); // ADR-002 §8: a GET takes no Idempotency-Key
  });

  test('К1: PATCH /sequences/{kind} is a write route with the errors of the task', () => {
    const r = setStartRoute();
    expect(r.access).toBe('write'); // "Маршрути": PATCH "задава началния номер"
    expect(r.idempotencyKey).toBe(false); // ADR-002 §8: the key is for POST; PATCH sends `version`
    expect([...r.errors]).toEqual(
      expect.arrayContaining([
        'VALIDATION_FAILED', // "Маршрути ... Грешки 400"
        'START_NUMBER_ALREADY_SET', // "409 START_NUMBER_ALREADY_SET"
        'VERSION_CONFLICT', // "409 VERSION_CONFLICT"
        'START_NUMBER_TOO_LOW', // "422 START_NUMBER_TOO_LOW"
      ]),
    );
  });

  test('К1: both routes belong to the module invoicing (ADR-011: number_sequences)', () => {
    expect(listRoute().module).toBe('invoicing'); // ADR-011 "invoicing ... number_sequences"; ADR-002 §9 "Издаване"
    expect(setStartRoute().module).toBe('invoicing'); // ADR-011
  });

  test('К1: openapi.json has GET /sequences and PATCH /sequences/{kind}', () => {
    const doc = JSON.parse(readFileSync(join(repoRoot, 'packages/shared/openapi.json'), 'utf8')) as {
      paths?: Record<string, Record<string, unknown>>;
    };
    const paths = doc.paths ?? {};
    const get = '/api/v1/companies/{companyId}/sequences'; // К1
    const patch = '/api/v1/companies/{companyId}/sequences/{kind}'; // К1
    expect(paths[get]?.['get'], `openapi.json has no GET ${get}`).toBeDefined(); // К1
    expect(paths[patch]?.['patch'], `openapi.json has no PATCH ${patch}`).toBeDefined(); // К1
  });

  // The query key of the GET hook is checked at run time in apps/web/src/shared/api/mocks/sequences.test.ts.
  test('К1: generated/ has a hook for each route', () => {
    const files = filesUnder(generatedDir).filter((f) => /\.tsx?$/.test(f));
    for (const r of [listRoute(), setStartRoute()]) {
      const hook = `use${r.name.charAt(0).toUpperCase()}${r.name.slice(1)}`; // Orval: operationId -> use<Name>
      const exporting = new RegExp(`export\\s+(?:const|function)\\s+${hook}\\b`);
      const file = files.find((f) => exporting.test(readFileSync(f, 'utf8')));
      expect(file, `no generated hook ${hook} for ${r.method} ${r.path}`).toBeDefined(); // К1 "hooks-овете са в generated/"
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К2

describe('К2: the request schema of PATCH /sequences/{kind}', () => {
  test('К2: "150" and "0000000150" pass', () => {
    expect(bodySchema().safeParse({ startNumber: '150', version: 1 }).success).toBe(true); // К2
    expect(bodySchema().safeParse({ startNumber: '0000000150', version: 1 }).success).toBe(true); // К2
  });

  test.each([
    ['"0"', '0'], // К2
    ['""', ''], // К2
    ['"12345678901" (11 digits)', '12345678901'], // К2
    ['"15а" (Cyrillic а)', '15а'], // К2
    ['the number 150 (not text)', 150], // К2
    ['"0000000000" (zero with leading zeros)', '0000000000'], // "Заявката": "по-голям от 0"; "водещите нули не са нужни"
  ])('К2: %s gives "Номерът е от 1 до 10 цифри и е по-голям от 0"', (_label, value) => {
    const messages = startNumberMessages(value);
    expect(messages.length, `startNumber ${JSON.stringify(value)} passed the schema`).toBeGreaterThan(0); // К2
    for (const m of messages) expect(m).toBe(NUMBER_MESSAGE); // К2; "Текстовете на грешките"
  });

  test('Заявката: startNumber and version are required', () => {
    expect(bodySchema().safeParse({ version: 1 }).success).toBe(false); // "startNumber | Задължително: да"
    expect(bodySchema().safeParse({ startNumber: '150' }).success).toBe(false); // "PATCH ... праща version"; ADR-002 §8
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К3

describe('К3: the numbers in the answer are exactly 10 digits', () => {
  test('К3: the answer of PATCH takes the example sequence of the task and a sequence with no number set', () => {
    const response = setStartRoute().response;
    expect(response.safeParse(SET_SEQUENCE).success).toBe(true); // "Поредицата в отговора", the examples
    expect(response.safeParse({ ...UNSET_SEQUENCE, kind: 'protocol_117' }).success).toBe(true); // К4 values
  });

  test('К3: the answer of PATCH refuses lastNumber "151"', () => {
    const response = setStartRoute().response;
    expect(response.safeParse({ ...SET_SEQUENCE, lastNumber: '151' }).success).toBe(false); // К3
  });

  test('К3: the answer of GET refuses lastNumber "151" in one of the sequences', () => {
    const response = listRoute().response;
    const others = [
      { ...UNSET_SEQUENCE, kind: 'protocol_117' },
      { ...UNSET_SEQUENCE, kind: 'sales_report' },
    ];
    expect(response.safeParse(list([SET_SEQUENCE, ...others])).success).toBe(true); // "GET /sequences: трите поредици"
    expect(response.safeParse(list([{ ...SET_SEQUENCE, lastNumber: '151' }, ...others])).success).toBe(false); // К3
  });

  test('К3: nextNumber and suggestedStartNumber are 10 digits too, and never a number', () => {
    const response = setStartRoute().response;
    // К3 "номерата в отговора са точно 10 цифри"; Agent notes "Номерата са текст навсякъде в API-то".
    expect(response.safeParse({ ...SET_SEQUENCE, nextNumber: '152' }).success).toBe(false);
    expect(response.safeParse({ ...SET_SEQUENCE, nextNumber: '00000001520' }).success).toBe(false);
    expect(response.safeParse({ ...SET_SEQUENCE, lastNumber: 151 }).success).toBe(false);
    expect(response.safeParse({ ...UNSET_SEQUENCE, suggestedStartNumber: '1' }).success).toBe(false);
  });

  test('Поредицата в отговора: startNumberSetAt is a moment with a time zone', () => {
    const response = setStartRoute().response;
    // ADR-002 §8 "моменти в ISO с часова зона"; the example "2026-12-01T08:05:00Z".
    expect(response.safeParse({ ...SET_SEQUENCE, startNumberSetAt: '2026-12-01T08:05:00' }).success).toBe(false);
  });

  test('Поредицата в отговора: kind is one of SEQUENCE_KINDS', () => {
    const response = setStartRoute().response;
    expect(response.safeParse({ ...SET_SEQUENCE, kind: 'credit_note' }).success).toBe(false); // "kind": the three kinds
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К7

describe('К7: ERROR_CODES', () => {
  test('К7: ERROR_CODES has START_NUMBER_ALREADY_SET, START_NUMBER_TOO_LOW and START_NUMBER_REQUIRED', () => {
    expect([...ERROR_CODES]).toEqual(
      expect.arrayContaining(['START_NUMBER_ALREADY_SET', 'START_NUMBER_TOO_LOW', 'START_NUMBER_REQUIRED']), // К7
    );
  });

  test('К7: START_NUMBER_ALREADY_SET is 409 and START_NUMBER_TOO_LOW is 422', () => {
    const status: Readonly<Record<string, number>> = ERROR_STATUS;
    expect(status['START_NUMBER_ALREADY_SET']).toBe(409); // "Маршрути": "409 START_NUMBER_ALREADY_SET"
    expect(status['START_NUMBER_TOO_LOW']).toBe(422); // "Маршрути": "422 START_NUMBER_TOO_LOW"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К8

describe('К8: the params schema of PATCH /sequences/{kind}', () => {
  test('К8: every kind of SEQUENCE_KINDS passes', () => {
    expect([...SEQUENCE_KINDS]).toEqual(['invoice', 'protocol_117', 'sales_report']); // INV-115; "kind" of the task
    for (const kind of SEQUENCE_KINDS) {
      expect(paramsSchema().safeParse({ companyId: COMPANY_ID, kind }).success, kind).toBe(true); // К8
    }
  });

  test.each(['credit_note', 'debit_note', 'INVOICE', 'protocol-117', ''])(
    'К8: kind "%s" is not from SEQUENCE_KINDS and does not pass',
    (kind) => {
      expect(paramsSchema().safeParse({ companyId: COMPANY_ID, kind }).success).toBe(false); // К8
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------
// К9: "Когато сравня клона с main, тогава промени има само в packages/shared/** и apps/web/src/shared/api/**."
// The check compares the INV-160 branch with main and is skipped on other branches (after the merge, main is HEAD).

function git(args: string[], cwd: string = repoRoot): string | null {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.trim() : null;
}

function branchName(): string {
  return process.env['GITHUB_HEAD_REF'] ?? git(['rev-parse', '--abbrev-ref', 'HEAD']) ?? '';
}

const ALLOWED = [/^packages\/shared\//, /^apps\/web\/src\/shared\/api\//]; // К9

// The one exception, by Yoan's answer relayed by the runner in the implementer's round: `.gitleaksignore` may get the
// fingerprint of the made-up company id of an early test commit of this branch (2813e4a, `COMPANY_KEY` in
// apps/web/src/shared/api/mocks/sequences.test.ts), which the full-history secret scan finds. Only added lines, each a
// comment or a fingerprint of a file of this task's contract; nothing removed. Everything else stays К9.
const GITLEAKS_IGNORE = '.gitleaksignore';
const INV_160_FINGERPRINT = /^[0-9a-f]{40}:(packages\/shared\/|apps\/web\/src\/shared\/api\/)[^:]+:[a-z0-9-]+:\d+$/;

// INV-205 К1 (the review warning on INV-160 at this line): the test reads only the refs the checkout already has and
// never runs `git fetch`; when neither origin/main nor main is there, К9 fails with this error instead of being skipped,
// so a К9 that was not checked cannot pass unnoticed.
function mainBase(cwd: string = repoRoot): string {
  const base = ['origin/main', 'main'].map((ref) => git(['merge-base', 'HEAD', ref], cwd)).find((b) => b);
  if (base) return base;
  throw new Error('К9: no origin/main or main in the checkout to compare the branch with; fetch main before the tests');
}

describe('INV-205 К1: a missing main makes К9 fail, never skip, and the test does not fetch', () => {
  function tempRepo(withMain: boolean): string {
    const dir = mkdtempSync(join(tmpdir(), 'inv-205-'));
    const run = (args: string[]): void => {
      const r = spawnSync('git', ['-c', 'user.name=Тест', '-c', 'user.email=test@invoicely.invalid', ...args], {
        cwd: dir,
        encoding: 'utf8',
      });
      if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    };
    run(['init', '--quiet', '--initial-branch', withMain ? 'main' : 'inv-160-other']);
    // a remote that does not exist: a `git fetch` would fail, but the test must not even try
    run(['remote', 'add', 'origin', join(dir, 'no-such-remote')]);
    run(['commit', '--quiet', '--allow-empty', '-m', 'first']);
    if (withMain) run(['checkout', '--quiet', '-b', 'inv-160-other']);
    return dir;
  }

  test('INV-205 К1: without origin/main and main, mainBase throws instead of returning a value that skips К9', () => {
    const dir = tempRepo(false);
    try {
      expect(() => mainBase(dir)).toThrow(/К9/); // INV-205 К1: "правя липсващия main грешка вместо пропуснат тест"
      expect(existsSync(join(dir, '.git', 'FETCH_HEAD'))).toBe(false); // INV-205 К1: "маха fetch"
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('INV-205 К1: with a local main, mainBase gives the merge base and does not fetch', () => {
    const dir = tempRepo(true);
    try {
      expect(mainBase(dir)).toBe(git(['rev-parse', 'main'], dir)); // the branch starts at main's only commit
      expect(existsSync(join(dir, '.git', 'FETCH_HEAD'))).toBe(false); // INV-205 К1: "маха fetch"
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('К9: the branch changes only the contract and the client of the web', () => {
  test('К9: every file changed against main is in packages/shared/** or apps/web/src/shared/api/** (or .gitleaksignore)', (ctx) => {
    if (!/^inv-160\b/i.test(branchName())) {
      ctx.skip(); // compares the INV-160 branch with main
      return;
    }
    const base = mainBase(); // INV-205 К1: throws when main is missing, so К9 fails instead of being skipped
    const tracked = (git(['diff', '--name-only', '--no-renames', base]) ?? '').split('\n');
    const untracked = (git(['ls-files', '-o', '--exclude-standard']) ?? '').split('\n');
    const changed = [...tracked, ...untracked].filter((f) => f !== '');
    const outside = changed.filter((f) => f !== GITLEAKS_IGNORE && !ALLOWED.some((re) => re.test(f)));
    expect(outside).toEqual([]); // К9
  });

  test('К9: .gitleaksignore only gains comments and fingerprints of files of this contract', (ctx) => {
    if (!/^inv-160\b/i.test(branchName())) {
      ctx.skip(); // compares the INV-160 branch with main
      return;
    }
    const base = mainBase(); // INV-205 К1: throws when main is missing, so К9 fails instead of being skipped
    const diff = (git(['diff', '--unified=0', base, '--', GITLEAKS_IGNORE]) ?? '').split('\n');
    const removed = diff.filter((l) => l.startsWith('-') && !l.startsWith('---'));
    const added = diff.filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1).trim());
    expect(removed).toEqual([]); // the fingerprints of main stay
    const other = added.filter((l) => l !== '' && !l.startsWith('#') && !INV_160_FINGERPRINT.test(l));
    expect(other).toEqual([]); // К9: only this task's files are ignored
  });
});
