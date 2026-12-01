// INV-79: the check of packages/db/reference/chart_templates.csv (the БАЛАНС chart, INV-77) against the chart of НАП,
// and its report packages/db/reference/chart_templates.check.md. One test (or more) per criterion К1-К9.
//
// Sources: the task's criteria; its table of sources (НАП SAF-T V1.0.3 NRA_Nom_Accounts, published 13.10.2026; the
// rules of saft-bridge.com as written in the task: 1:1 by number where the code exists; 601, 602, 606, 609 are not
// codes, only the five-digit codes under them; 453 is not a code, 4531 and 4532 are); the list "Сметкопланът на НАП"
// (packages/db/test/nra-nom-accounts.ts); the list "Сметкопланът на БАЛАНС" (217 accounts, balans.bg version 180, read
// on 01.12.2026); Agent notes (a subaccount inherits its parent's code and type, ADR-012 §1); ADR-012 §1 "Сметки".
//
// The task gives no code contract: the units under test are the CSV and the report. The CSV is read as in
// chart-templates.test.ts (RFC 4180, a BOM, a header row with the column names). The report has no format in the task;
// the format this test reads (decided by test-author from К7 and К9) is:
//   - a heading with "Източници", naming NRA_Nom_Accounts V1.0.3 with 13.10.2026, saft-bridge.com with the date it was
//     read, and balans.bg with 01.12.2026;
//   - three counters, each on its own line: "Проверени: N", "Без поправка: N", "Поправени: N" (the word "сметки" may
//     follow the label, the number may be bold, a table row "| Проверени | N |" is also read). Поправени counts the
//     accounts with at least one correction;
//   - a markdown table with the columns Сметка | Поле | Беше | Стана | Правило: one row per corrected field; Сметка is
//     the account code, Поле a CSV column name (e.g. nap_account_code), Стана the value now in the CSV ("—" or empty for
//     an empty value), Правило the rule (e.g. К3);
//   - a heading with "Спорни": one list item or table row per disputed account, with the account code first and the
//     NAP code it now has; the section mentions INV-72 when it is not empty.
import { describe, expect, test } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NRA_NOM_ACCOUNTS } from './test/nra-nom-accounts.js';

const pkgDir = dirname(fileURLToPath(import.meta.url));
const CSV_PATH = join(pkgDir, 'reference', 'chart_templates.csv'); // Agent notes: "в packages/db/reference/"
const REPORT_PATH = join(pkgDir, 'reference', 'chart_templates.check.md'); // К7 "До файла има доклад chart_templates.check.md"
const NRA_LIST_PATH = join(pkgDir, 'test', 'nra-nom-accounts.ts'); // К1 "записани в repo-то като тестов файл"

const COLUMNS = [
  'id',
  'code',
  'name',
  'parent_code',
  'account_type',
  'nap_account_code',
  'analytics',
  'source',
  'version',
  'valid_from',
  'valid_to',
  'supersedes_id',
  'superseded_by_id',
  'approved_by',
] as const;
type Column = (typeof COLUMNS)[number];
type Row = Record<Column, string>;

// The codes of the list "Сметкопланът на БАЛАНС" of the task (217 accounts), in its order.
const BALANS_CODES: readonly string[] = [
  '101', '102', '103', '104',
  '111', '112', '113', '114', '115', '116', '117', '119',
  '121', '122', '123', '124', '125',
  '151', '152', '153', '154', '156', '159',
  '2011', '2012', '202', '203', '204', '205', '206', '207', '209',
  '211', '212', '213', '214', '219',
  '221', '222', '223', '224', '225', '226', '227', '228', '229',
  '231', '232',
  '2412', '2413', '2414', '2415', '2416', '2417', '2419', '2421', '2422', '2429', '2431', '2432', '2433',
  '251', '252',
  '271', '272', '273', '274', '279',
  '281', '282', '283', '284', '285', '286', '287',
  '291', '292', '293', '294', '295', '296', '297',
  '301', '302', '303', '304',
  '311', '312', '313', '314', '315', '316', '319',
  '401', '402', '403', '404', '405', '408', '409',
  '411', '412', '413', '414', '415', '418', '419',
  '421', '422', '423', '424', '425', '426', '427', '429',
  '441', '442', '443', '444', '445',
  '4521', '4522', '4531', '4532', '4536', '4537', '4538', '4539', '454', '456', '457', '459',
  '461', '462', '463', '469',
  '491', '492', '493', '494', '495', '496', '497', '498', '499',
  '501', '502', '503', '504', '505', '506', '507', '509',
  '511', '512', '513', '514', '519',
  '601', '602', '603', '604', '605', '606', '607', '608', '609',
  '611', '612', '613', '614', '615',
  '621', '623', '624', '625', '629',
  '651', '652',
  '701', '702', '703', '704', '705', '706', '707', '708', '709',
  '711', '712', '713', '714',
  '721', '722', '723', '724', '725', '729',
  '751', '752', '753', '754',
  '911', '912', '913', '914',
  '981', '982', '983', '984', '985', '989',
  '991', '992', '993', '994', '999',
];

// БАЛАНС codes that are not НАП codes (read from the two lists of the task): the amortization accounts 2412-2433 and
// 291-297, 418, the four groups of К3, 711-714 and 985. Every other БАЛАНС code is a НАП code: 217 - 30 = 187.
const NOT_NRA_CODES: readonly string[] = [
  '2412', '2413', '2414', '2415', '2416', '2417', '2419', '2421', '2422', '2429', '2431', '2432', '2433',
  '291', '292', '293', '294', '295', '296', '297',
  '418',
  '601', '602', '606', '609',
  '711', '712', '713', '714',
  '985',
];

// К2 and К8: the numbers that are a НАП code but whose НАП name means another account (the two lists of the task):
// 221 дъщерни / НАП смесени, 223 смесени / НАП имоти, 224 имоти / НАП държани до падеж, 225 държани до падеж / НАП
// по амортизируема стойност, 228 на разположение за продажба / НАП държани за търгуване, 456 акцизи / НАП данъци върху
// разходите, 457 митници / НАП акцизи. Decision of test-author: these cannot be linked unambiguously (К8), so each keeps
// its own number (К2) or gets another НАП code and is listed as disputed (К8).
const NUMBER_VS_MEANING: readonly string[] = ['221', '223', '224', '225', '228', '456', '457'];

// К3 and the saft-bridge rule: the groups that are not НАП codes, and the "other" code under each.
const K3_OTHER: Readonly<Record<string, string>> = {
  '601': '60105', // К3 "Без ясен смисъл кодът е „другият“: 60105"
  '602': '60212', // К3 "60212"
  '606': '60605', // К3 "60605"
  '609': '60909', // К3 "60909"
};

const NAP_SINGLE_CODE = /^\d{3,5}$/; // ADR-012 §1 "точно една сметка на НАП (3 до 5 цифри)"

// ---------------------------------------------------------------------------------------------------------------
// Reading

function parseCsv(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      record.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return records.filter((r) => !(r.length === 1 && r[0] === ''));
}

function readRows(): Row[] {
  expect(existsSync(CSV_PATH), `${CSV_PATH} is missing`).toBe(true);
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(readFileSync(CSV_PATH));
  const [header = [], ...records] = parseCsv(text);
  return records.map((rec) => {
    const row = {} as Row;
    for (const col of COLUMNS) {
      const at = header.indexOf(col);
      row[col] = at >= 0 ? (rec[at] ?? '') : '';
    }
    return row;
  });
}

function byCode(rows: readonly Row[]): Map<string, Row> {
  return new Map(rows.map((r) => [r.code, r]));
}

// Agent notes / ADR-012 §1: a subaccount with an empty nap_account_code takes its parent's, up the chain.
function napOf(row: Row, codes: Map<string, Row>): string {
  let current: Row | undefined = row;
  const seen = new Set<string>();
  while (current && current.nap_account_code === '' && current.parent_code !== '' && !seen.has(current.code)) {
    seen.add(current.code);
    current = codes.get(current.parent_code);
  }
  return current?.nap_account_code ?? '';
}

// The chain of codes from the account up to its top parent (the account itself first).
function lineage(row: Row, codes: Map<string, Row>): string[] {
  const chain: string[] = [];
  let current: Row | undefined = row;
  while (current && !chain.includes(current.code)) {
    chain.push(current.code);
    current = current.parent_code === '' ? undefined : codes.get(current.parent_code);
  }
  return chain;
}

// A subaccount written as "602/1" or "6021" with no parent_code still belongs to its group.
function inGroup(row: Row, codes: Map<string, Row>, group: string): boolean {
  return lineage(row, codes).some((c) => c === group || c.startsWith(`${group}/`)) || (row.code.startsWith(group) && row.code !== group && /^\d+$/.test(row.code) && row.code.length > group.length);
}

const NRA = new Set(NRA_NOM_ACCOUNTS.map((a) => a.code));

// К6: each violation names the account and the code, so a red `pnpm test` says which.
function notInNra(rows: readonly Row[]): string[] {
  const codes = byCode(rows);
  return rows.map((r) => [r.code, napOf(r, codes)] as const).filter(([, nap]) => !NRA.has(nap)).map(([code, nap]) => `${code} -> "${nap}"`);
}

function notSameNumber(rows: readonly Row[], accounts: readonly string[]): string[] {
  const codes = byCode(rows);
  return accounts.map((a) => [a, codes.get(a)] as const).map(([a, r]) => [a, r ? napOf(r, codes) : '(missing)'] as const).filter(([a, nap]) => nap !== a).map(([a, nap]) => `${a} -> "${nap}"`);
}

function k3Violations(rows: readonly Row[]): string[] {
  const codes = byCode(rows);
  const wrong: string[] = [];
  for (const r of rows) {
    for (const group of Object.keys(K3_OTHER)) {
      if (!inGroup(r, codes, group)) continue;
      const nap = napOf(r, codes);
      if (!(nap.length === 5 && nap.startsWith(group) && NRA.has(nap))) wrong.push(`${r.code} (group ${group}) -> "${nap}"`);
    }
  }
  return wrong;
}

function k4Violations(rows: readonly Row[]): string[] {
  const codes = byCode(rows);
  const wrong: string[] = [];
  for (const r of rows) {
    const nap = napOf(r, codes);
    if (r.code === '453') wrong.push(`453 is a row`); // К4 "453 сама код няма"; Agent notes "В БАЛАНС няма сметки 453"
    if (nap === '453') wrong.push(`${r.code} -> "453"`); // К4; saft-bridge "453 няма"
    const chain = lineage(r, codes);
    if (chain.includes('4531') && nap !== '4531') wrong.push(`${r.code} (under 4531) -> "${nap}"`); // К4 "4531 (за покупките)"
    if (chain.includes('4532') && nap !== '4532') wrong.push(`${r.code} (under 4532) -> "${nap}"`); // К4 "4532 (за продажбите)"
  }
  return wrong;
}

function k5Violations(rows: readonly Row[]): string[] {
  const codes = byCode(rows);
  const wrong: string[] = [];
  const seen = new Map<string, number>();
  for (const r of rows) seen.set(r.code, (seen.get(r.code) ?? 0) + 1);
  for (const [code, n] of seen) if (n > 1) wrong.push(`${code} appears ${n} times`);
  for (const r of rows) {
    const nap = napOf(r, codes);
    if (!NAP_SINGLE_CODE.test(nap)) wrong.push(`${r.code} -> "${nap}"`);
  }
  return wrong;
}

// ---------------------------------------------------------------------------------------------------------------
// The report

function readReport(): string {
  expect(existsSync(REPORT_PATH), `${REPORT_PATH} is missing`).toBe(true);
  return readFileSync(REPORT_PATH, 'utf8');
}

function section(report: string, word: RegExp): string[] | undefined {
  const lines = report.split(/\r?\n/);
  const start = lines.findIndex((l) => /^#{1,6}\s/.test(l) && word.test(l));
  if (start < 0) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^#{1,6}\s/.test(l));
  return end < 0 ? rest : rest.slice(0, end);
}

function counter(report: string, label: string): number | undefined {
  const re = new RegExp(`(?:^|[^\\p{L}])${label}(?:\\s+сметки)?\\**\\s*[:|]\\s*\\**\\s*(\\d+)`, 'iu');
  const m = re.exec(report);
  return m?.[1] === undefined ? undefined : Number(m[1]);
}

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim().replace(/`/g, '').replace(/\*\*/g, '').trim());
}

const EMPTY = new Set(['', '—', '–', '-', '(празно)', 'празно', '""']);
const norm = (v: string): string => (EMPTY.has(v) ? '' : v.replace(/^"(.*)"$/, '$1'));

type Correction = { account: string; field: string; was: string; now: string; rule: string };

function corrections(report: string): Correction[] | undefined {
  const lines = report.split(/\r?\n/);
  const want = ['сметка', 'поле', 'беше', 'стана', 'правило'];
  const at = lines.findIndex((l) => l.trim().startsWith('|') && want.every((w) => cells(l).some((c) => c.toLowerCase().includes(w))));
  if (at < 0) return undefined;
  const header = cells(lines[at] ?? '').map((c) => c.toLowerCase());
  const col = (w: string): number => header.findIndex((c) => c.includes(w));
  const out: Correction[] = [];
  for (const line of lines.slice(at + 2)) {
    if (!line.trim().startsWith('|')) break;
    const c = cells(line);
    out.push({
      account: c[col('сметка')] ?? '',
      field: c[col('поле')] ?? '',
      was: norm(c[col('беше')] ?? ''),
      now: norm(c[col('стана')] ?? ''),
      rule: c[col('правило')] ?? '',
    });
  }
  return out;
}

// The disputed accounts: list items or table rows of the "Спорни" section, the first БАЛАНС code in each.
function disputed(report: string): { account: string; line: string }[] | undefined {
  const lines = section(report, /спорн/iu);
  if (!lines) return undefined;
  const known = new Set(BALANS_CODES);
  const out: { account: string; line: string }[] = [];
  for (const line of lines) {
    if (!/^\s*([-*+]|\d+\.|\|)/.test(line)) continue;
    const account = (line.match(/(?<![\d/])\d{3,5}(?![\d/])/g) ?? []).find((t) => known.has(t));
    if (account) out.push({ account, line });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Sanity of the expected data (both lists come from the task text)

describe('expected data of this test', () => {
  test('the БАЛАНС list has 217 codes, each once; 30 are not НАП codes, 187 are', () => {
    expect(BALANS_CODES).toHaveLength(217); // list header "217 сметки"
    expect(new Set(BALANS_CODES).size).toBe(217);
    expect(NOT_NRA_CODES.filter((c) => NRA.has(c))).toEqual([]);
    expect(BALANS_CODES.filter((c) => !NRA.has(c))).toEqual([...NOT_NRA_CODES]);
    expect(BALANS_CODES.filter((c) => NRA.has(c))).toHaveLength(187);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К1

describe('К1: every NAP code in the file is in NRA_Nom_Accounts (360 accounts, a test file with source and date)', () => {
  test('К1: the НАП list in the repo has 360 accounts, each code once', () => {
    expect(NRA_NOM_ACCOUNTS).toHaveLength(360); // К1 "360 сметки"
    expect(NRA.size).toBe(360); // К1
  });

  test('К1: the НАП list file names its source and date (SAF-T V1.0.3, NRA_Nom_Accounts, 13.10.2026)', () => {
    const text = readFileSync(NRA_LIST_PATH, 'utf8');
    expect(text).toContain('NRA_Nom_Accounts'); // К1 "с източника"
    expect(text).toContain('V1.0.3'); // table of sources "SAF-T_BG_Structure_Definition V1.0.3"
    expect(text).toContain('13.10.2026'); // К1 "и датата"; table of sources "публикуван на 13.10.2026"
  });

  test('К1: every nap_account_code, own or inherited, is a code of NRA_Nom_Accounts', () => {
    const rows = readRows();
    expect(rows.length).toBeGreaterThan(0);
    expect(notInNra(rows)).toEqual([]); // К1 "всеки код по НАП във файла е в списъка"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К2

describe('К2: an account whose number is a NAP code has that same code', () => {
  test('К2: the examples 401, 411, 501, 503, 604, 702 map to the same number', () => {
    expect(notSameNumber(readRows(), ['401', '411', '501', '503', '604', '702'])).toEqual([]); // К2 "пример: 401, 411, 501, 503, 604, 702"
  });

  test('К2: every БАЛАНС account whose number is a NAP code maps 1:1 (except the 7 whose NAP name means another account)', () => {
    const accounts = BALANS_CODES.filter((c) => NRA.has(c) && !NUMBER_VS_MEANING.includes(c));
    expect(accounts).toHaveLength(180); // 187 - 7
    expect(notSameNumber(readRows(), accounts)).toEqual([]); // К2; saft-bridge "1:1 по номер, където кодът съществува"
  });

  test('К2/К8: 221, 223, 224, 225, 228, 456, 457 keep their number or are listed as disputed', () => {
    const rows = readRows();
    const codes = byCode(rows);
    const listed = new Set((disputed(readReport()) ?? []).map((d) => d.account));
    const wrong = NUMBER_VS_MEANING.map((a) => [a, codes.get(a)] as const)
      .map(([a, r]) => [a, r ? napOf(r, codes) : '(missing)'] as const)
      .filter(([a, nap]) => nap !== a && !listed.has(a))
      .map(([a, nap]) => `${a} -> "${nap}", not in the disputed list`);
    expect(wrong).toEqual([]); // К2 (same number) or К8 (disputed, in the report)
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К3

describe('К3: 601, 602, 606, 609 and their subaccounts map to a five-digit code under them', () => {
  test('К3: no account maps to 601, 602, 606 or 609', () => {
    const rows = readRows();
    const codes = byCode(rows);
    const wrong = rows.filter((r) => Object.keys(K3_OTHER).includes(napOf(r, codes))).map((r) => `${r.code} -> "${napOf(r, codes)}"`);
    expect(rows.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]); // К3; saft-bridge "601, 602, 606 и 609 не са валидни кодове"
  });

  test('К3: every account in these groups (own code or subaccount) has a five-digit NAP code under its group', () => {
    const rows = readRows();
    expect(rows.length).toBeGreaterThan(0);
    expect(k3Violations(rows)).toEqual([]); // К3 "кодът по НАП е петцифрен под тях"
  });

  test('К3: the group accounts without a clear sense take the "other" code: 601->60105, 602->60212, 606->60605, 609->60909', () => {
    const codes = byCode(readRows());
    const got = Object.keys(K3_OTHER).map((c) => {
      const r = codes.get(c);
      return [c, r ? napOf(r, codes) : '(missing)'];
    });
    expect(got).toEqual([
      ['601', '60105'], // К3 "Без ясен смисъл ... 60105"; БАЛАНС 601 "Разходи за материали" names no kind of material
      ['602', '60212'], // К3 "60212"; БАЛАНС 602 "Разходи за външни услуги" names no kind of service
      ['606', '60605'], // К3 "60605"; БАЛАНС 606 "Разходи за данъци, такси и други подобни плащания" names no tax
      ['609', '60909'], // К3 "60909"; БАЛАНС 609 "Други разходи" = НАП 60909 "Други разходи"
    ]);
  });

  test('К3: a subaccount for rent under 602 maps to 60202, one for business trips under 609 to 60901', () => {
    const rows = readRows();
    const codes = byCode(rows);
    const wrong: string[] = [];
    for (const r of rows) {
      const nap = napOf(r, codes);
      if (inGroup(r, codes, '602') && r.code !== '602' && /наем/iu.test(r.name) && !/персонал/iu.test(r.name) && nap !== '60202')
        wrong.push(`${r.code} "${r.name}" -> "${nap}"`); // К3 "„Разходи за наем“ → 60202"
      if (inGroup(r, codes, '609') && r.code !== '609' && /командировк/iu.test(r.name) && nap !== '60901')
        wrong.push(`${r.code} "${r.name}" -> "${nap}"`); // К3 "„Командировки“ → 60901"
    }
    expect(wrong).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К4

describe('К4: 453 is not a code; 4531 is for purchases, 4532 for sales', () => {
  test('К4: 4531 maps to 4531 and 4532 to 4532', () => {
    const codes = byCode(readRows());
    const nap = (c: string): string => {
      const r = codes.get(c);
      return r ? napOf(r, codes) : '(missing)';
    };
    expect(nap('4531')).toBe('4531'); // К4 "4531 (за покупките)"
    expect(nap('4532')).toBe('4532'); // К4 "4532 (за продажбите)"
  });

  test('К4: no row 453, no account mapped to 453, every subaccount of 4531/4532 keeps 4531/4532', () => {
    const rows = readRows();
    expect(rows.length).toBeGreaterThan(0);
    expect(k4Violations(rows)).toEqual([]); // К4; Agent notes "В БАЛАНС няма сметки 453, 452 и 201"
  });

  test('К4: the same holds for 452 and 201: no row and no NAP code 452 or 201', () => {
    const rows = readRows();
    const codes = byCode(rows);
    const wrong = rows.filter((r) => ['452', '201'].includes(r.code) || ['452', '201'].includes(napOf(r, codes))).map((r) => `${r.code} -> "${napOf(r, codes)}"`);
    expect(rows.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]); // Agent notes "В БАЛАНС няма сметки 453, 452 и 201 ... К4 важи за тях"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К5

describe('К5: no account has two NAP codes', () => {
  test('К5: each account is one row, and its nap_account_code is exactly one code of 3 to 5 digits', () => {
    const rows = readRows();
    expect(rows.length).toBeGreaterThan(0);
    expect(k5Violations(rows)).toEqual([]); // К5; "Инструкции": "една аналитична сметка има точно един код по НАП"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К6

describe('К6: the checks are permanent and name the account and the code', () => {
  const base: Row = Object.fromEntries(COLUMNS.map((c) => [c, ''])) as Row;
  const row = (code: string, nap: string, parent = ''): Row => ({ ...base, code, nap_account_code: nap, parent_code: parent });

  test('К6: an invalid code (К1) is reported with the account and the code', () => {
    expect(notInNra([row('602', '602')])).toEqual(['602 -> "602"']); // К6 "казва сметката и кода"
  });

  test('К6: a number not kept 1:1 (К2) is reported with the account and the code', () => {
    expect(notSameNumber([row('401', '409')], ['401'])).toEqual(['401 -> "409"']); // К6
  });

  test('К6: a 60x account without a five-digit code (К3) is reported with the account and the code', () => {
    expect(k3Violations([row('609', '609'), row('609/1', '', '609')])).toEqual(['609 (group 609) -> "609"', '609/1 (group 609) -> "609"']); // К6
  });

  test('К6: 453 (К4) is reported with the account and the code', () => {
    expect(k4Violations([row('4531', '453')])).toEqual(['4531 -> "453"', '4531 (under 4531) -> "453"']); // К6
  });

  test('К6: two codes on one account (К5) are reported with the account and the codes', () => {
    expect(k5Violations([row('503', '503;504')])).toEqual(['503 -> "503;504"']); // К6
  });

  test('К6: this file is in the vitest include of `pnpm test` (packages/**/*.test.ts)', () => {
    const config = readFileSync(join(pkgDir, '..', '..', 'vitest.config.ts'), 'utf8');
    expect(config).toContain("'packages/**/*.test.ts'"); // К6 "`pnpm test` пада"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К7

describe('К7: the report chart_templates.check.md next to the file', () => {
  test('К7: the report exists next to chart_templates.csv', () => {
    expect(existsSync(REPORT_PATH), `${REPORT_PATH} is missing`).toBe(true); // К7
  });

  test('К7: it names the sources with their dates', () => {
    const report = readReport();
    const sources = section(report, /източници/iu);
    expect(sources, 'no heading "Източници"').toBeDefined();
    const text = (sources ?? []).join('\n');
    expect(text).toContain('NRA_Nom_Accounts'); // table of sources
    expect(text).toContain('V1.0.3'); // table of sources
    expect(text).toContain('13.10.2026'); // "публикуван на 13.10.2026"
    expect(text).toContain('balans.bg'); // table of sources
    expect(text).toContain('01.12.2026'); // Agent notes "прочетен на 01.12.2026"
    const saft = (sources ?? []).filter((l) => l.includes('saft-bridge.com'));
    expect(saft.length, 'saft-bridge.com is not named').toBeGreaterThan(0); // table of sources
    expect(saft.some((l) => /\d{2}\.\d{2}\.\d{4}/.test(l)), 'saft-bridge.com has no date').toBe(true); // К7 "източниците с датите"
  });

  test('К7: it says how many accounts were checked: 217', () => {
    expect(counter(readReport(), 'Проверени')).toBe(217); // К7 "колко сметки са проверени"; БАЛАНС list "217 сметки"
    expect(readRows()).toHaveLength(217);
  });

  test('К7: it has the table of corrections (Сметка, Поле, Беше, Стана, Правило) and every row matches the file', () => {
    const fixes = corrections(readReport());
    expect(fixes, 'no table with Сметка | Поле | Беше | Стана | Правило').toBeDefined();
    const codes = byCode(readRows());
    const wrong: string[] = [];
    for (const f of fixes ?? []) {
      const r = codes.get(f.account);
      if (!r) {
        wrong.push(`${f.account}: not an account of the file`);
        continue;
      }
      if (!(COLUMNS as readonly string[]).includes(f.field)) {
        wrong.push(`${f.account}: field "${f.field}" is not a column`);
        continue;
      }
      const now = r[f.field as Column];
      if (now !== f.now) wrong.push(`${f.account}.${f.field}: report says "${f.now}", file has "${now}"`); // К7 "стана"
      if (f.was === f.now) wrong.push(`${f.account}.${f.field}: "беше" equals "стана"`); // a correction changes something
      if (f.rule === '') wrong.push(`${f.account}.${f.field}: no rule`); // К7 "кое правило"
    }
    expect(wrong).toEqual([]);
  });

  test('К7: it has the section of disputed accounts; each names the NAP code the account now has', () => {
    const report = readReport();
    const items = disputed(report);
    expect(items, 'no heading "Спорни"').toBeDefined();
    const codes = byCode(readRows());
    const wrong = (items ?? [])
      .filter(({ account, line }) => {
        const r = codes.get(account);
        return !r || !line.includes(napOf(r, codes));
      })
      .map(({ account }) => account);
    expect(wrong).toEqual([]); // К7 "списък със спорните сметки"; К8 "получава най-близкия код"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К8

describe('К8: a disputed account gets the closest valid code, is in the report and goes to INV-72', () => {
  test('К8: every disputed account has a valid NAP code (and a five-digit one under 601/602/606/609)', () => {
    const rows = readRows();
    const listed = new Set((disputed(readReport()) ?? []).map((d) => d.account));
    const ofListed = (v: string): boolean => listed.has(v.split(/[\s(]/)[0] ?? '');
    expect(notInNra(rows).filter(ofListed)).toEqual([]); // К8 "получава най-близкия код"; К1
    expect(k3Violations(rows).filter(ofListed)).toEqual([]); // К8 "по правилата от К3"
  });

  test('К8: a non-empty disputed list says the accounts went to INV-72', () => {
    const report = readReport();
    const items = disputed(report) ?? [];
    const text = (section(report, /спорн/iu) ?? []).join('\n');
    if (items.length > 0) expect(text).toContain('INV-72'); // К8 "добавена като въпрос в INV-72"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К9

describe('К9: the counts in the report add up', () => {
  test('К9: checked = without correction + corrected, and corrected = the accounts in the table of corrections', () => {
    const report = readReport();
    const checked = counter(report, 'Проверени');
    const clean = counter(report, 'Без поправка');
    const fixed = counter(report, 'Поправени');
    expect(checked, 'no "Проверени: N"').toBeDefined();
    expect(clean, 'no "Без поправка: N"').toBeDefined();
    expect(fixed, 'no "Поправени: N"').toBeDefined();
    expect((clean ?? 0) + (fixed ?? 0)).toBe(checked); // К9 "проверени = без поправка + поправени"
    expect(fixed).toBe(new Set((corrections(report) ?? []).map((f) => f.account)).size); // К9; К7 table
  });
});
