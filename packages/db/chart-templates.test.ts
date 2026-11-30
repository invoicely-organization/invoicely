// INV-77: the draft of the БАЛАНС chart of accounts with its mapping to the NAP chart, as
// packages/db/reference/chart_templates.csv. One test (or more) per criterion К1-К9, each with its number in the name.
// К10 is the task summary (read by Yoan and the reviewer); К11 is e2e/chart-templates-scope.test.mjs.
// Sources: the task's column table ("Колона | Задължително | Правило | Пример"), К1-К9, ADR-012 §1 "Сметки",
// ADR-003 §4 and §9, ADR-006 §2 and §4, Discovery 2 "Сметкопланът".
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - the file is CSV per RFC 4180 (quoted fields may hold the delimiter, quotes and line breaks), first line the header
//   with the column names of the task's table; the delimiter is ',' (';' is accepted when the header uses it);
// - "lowest level" (най-ниското ниво) is a row whose code is no other row's parent_code;
// - inheritance is from the direct parent (К5 "родителят ѝ (по parent_code)").
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const FILE = join(dirname(fileURLToPath(import.meta.url)), 'reference', 'chart_templates.csv');

// The columns of the task's table; "общите колони за версия (ADR-006 §2)" are version, valid_from, valid_to,
// supersedes_id, superseded_by_id, approved_by (code and source are already in the table).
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
];

type Row = Record<string, string>;

function readBytes(): Buffer {
  if (!existsSync(FILE)) throw new Error(`packages/db/reference/chart_templates.csv is missing`);
  return readFileSync(FILE);
}

// RFC 4180 parser: quoted fields, "" inside quotes, CRLF or LF line ends.
function parseCsv(text: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) {
      record.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return records.filter((r) => !(r.length === 1 && r[0] === ''));
}

function load(): { header: string[]; records: string[][]; rows: Row[] } {
  // Drop a leading BOM (U+FEFF) if the decoder kept it; К2 checks the BOM bytes separately.
  const decoded = new TextDecoder('utf-8', { fatal: true }).decode(readBytes());
  const text = decoded.charCodeAt(0) === 0xfeff ? decoded.slice(1) : decoded;
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = firstLine.includes(',') || !firstLine.includes(';') ? ',' : ';';
  const [header = [], ...records] = parseCsv(text, delimiter);
  const rows = records.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
  return { header: header.map((h) => h.trim()), records, rows };
}

const byCode = (rows: Row[]): Map<string, Row> => new Map(rows.map((r) => [r.code ?? '', r]));
const parentCodes = (rows: Row[]): Set<string> => new Set(rows.map((r) => r.parent_code ?? '').filter((c) => c !== ''));
const leaves = (rows: Row[]): Row[] => {
  const parents = parentCodes(rows);
  return rows.filter((r) => !parents.has(r.code ?? ''));
};

// Own value, else the direct parent's (К3 "свой или наследен от родителя"; К5; ADR-012 §1 "Сметки").
function effective(rows: Row[], row: Row, column: 'account_type' | 'nap_account_code'): string {
  const own = row[column] ?? '';
  if (own !== '') return own;
  const parent = byCode(rows).get(row.parent_code ?? '');
  return parent?.[column] ?? '';
}

const ACCOUNT_TYPES = ['active', 'passive', 'bifunctional']; // task table, account_type; К3; ADR-003 §9
const NAP_CODE = /^\d{3,5}$/; // task table, nap_account_code "3 до 5 цифри"; К3; ADR-012 §1
const ANALYTICS = ['counterparty', 'employee', 'vehicle', 'none']; // task table, analytics; К8; ADR-003 §9
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i; // К6 "валиден UUID"

describe('К1: chart_templates.csv has one row per account with the columns of the task table', () => {
  test('К1: the file has exactly the columns of the task table', () => {
    const { header } = load();
    expect([...header].sort()).toEqual([...COLUMNS].sort()); // К1 "с колоните от таблицата горе"
  });

  test('К1: every line has one field per column and there are accounts', () => {
    const { header, records } = load();
    expect(records.length).toBeGreaterThan(0); // К1 "всяка сметка на БАЛАНС е на отделен ред"
    const bad = records.map((r, i) => [i + 2, r.length] as const).filter(([, n]) => n !== header.length);
    expect(bad).toEqual([]); // К1: one account per row, no broken lines
  });

  test('К1: every row has id, code, name, analytics and source filled', () => {
    const { rows } = load();
    for (const col of ['id', 'code', 'name', 'analytics', 'source']) {
      const empty = rows.filter((r) => (r[col] ?? '') === '').map((r) => r.code);
      expect(empty, `rows with empty ${col}`).toEqual([]); // task table: "Задължително: да"
    }
  });

  test('К1: the version columns are version 1 from 2026-01-01, without end, supersession or approval', () => {
    const { rows } = load();
    for (const r of rows) {
      expect(r.version, `version of ${r.code}`).toBe('1'); // task table: "version 1"
      expect(r.valid_from, `valid_from of ${r.code}`).toBe('2026-01-01'); // task table: "valid_from 2026-01-01"
      expect(r.valid_to, `valid_to of ${r.code}`).toBe(''); // task table: "valid_to ... празни"
      expect(r.supersedes_id, `supersedes_id of ${r.code}`).toBe(''); // task table: "supersedes_id ... празни"
      expect(r.superseded_by_id, `superseded_by_id of ${r.code}`).toBe(''); // task table: "superseded_by_id празни"
      expect(r.approved_by, `approved_by of ${r.code}`).toBe(''); // task table: "approved_by празно, докато Константин не потвърди"
    }
  });
});

describe('К2: the file opens in Excel with readable Cyrillic', () => {
  test('К2: the file starts with the UTF-8 BOM', () => {
    const bytes = readBytes();
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // К2 "файлът започва с BOM"
  });

  test('К2: the file is valid UTF-8', () => {
    const bytes = readBytes();
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(bytes)).not.toThrow(); // К2 "и е валиден UTF-8"
  });

  test('К2: "Каса в основна валута" reads as Cyrillic, with no mojibake such as "РљР°СЃР°"', () => {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(readBytes());
    expect(text).toContain('Каса в основна валута'); // К2
    expect(text).not.toContain('РљР°СЃР°'); // К2 "не „РљР°СЃР°“"
  });
});

describe('К3: every lowest-level account has account_type and nap_account_code, own or inherited', () => {
  test('К3: every lowest-level account has account_type active, passive or bifunctional', () => {
    const { rows } = load();
    const bad = leaves(rows)
      .map((r) => [r.code, effective(rows, r, 'account_type')])
      .filter(([, t]) => !ACCOUNT_TYPES.includes(t ?? ''));
    expect(bad).toEqual([]); // К3
  });

  test('К3: every lowest-level account has nap_account_code of 3 to 5 digits', () => {
    const { rows } = load();
    const bad = leaves(rows)
      .map((r) => [r.code, effective(rows, r, 'nap_account_code')])
      .filter(([, c]) => !NAP_CODE.test(c ?? ''));
    expect(bad).toEqual([]); // К3 "nap_account_code от 3 до 5 цифри"
  });

  test('К3: every filled account_type and nap_account_code, at any level, is valid', () => {
    const { rows } = load();
    const badTypes = rows.filter((r) => r.account_type !== '' && !ACCOUNT_TYPES.includes(r.account_type ?? '')).map((r) => r.code);
    const badCodes = rows.filter((r) => r.nap_account_code !== '' && !NAP_CODE.test(r.nap_account_code ?? '')).map((r) => r.code);
    expect(badTypes).toEqual([]); // task table: account_type "active, passive или bifunctional"
    expect(badCodes).toEqual([]); // task table: nap_account_code "3 до 5 цифри"
  });
});

describe('К4: every nap_account_code is in the NAP chart of accounts', () => {
  const NRA_CODES = new Set(NRA_NOM_ACCOUNTS.map((a) => a.code));

  test('К4: the NAP chart fixture has the 360 accounts of NRA_Nom_Accounts, each code once', () => {
    expect(NRA_NOM_ACCOUNTS.length).toBe(360); // К4 "360-те сметки от прикачения CSV"
    expect(NRA_CODES.size).toBe(360); // К4: 360 distinct codes
    expect(NRA_NOM_ACCOUNTS.filter((a) => !NAP_CODE.test(a.code)).map((a) => a.code)).toEqual([]); // ADR-012 §1 "3 до 5 цифри"
  });

  test('К4: every filled nap_account_code in the file is in NRA_Nom_Accounts', () => {
    const { rows } = load();
    const bad = rows
      .filter((r) => (r.nap_account_code ?? '') !== '' && !NRA_CODES.has(r.nap_account_code ?? ''))
      .map((r) => `${r.code} -> ${r.nap_account_code}`);
    expect(bad).toEqual([]); // К4 "всеки код го има там"
  });

  test('К4: every lowest-level account, own or inherited, points to an account of NRA_Nom_Accounts', () => {
    const { rows } = load();
    const bad = leaves(rows)
      .map((r) => `${r.code} -> ${effective(rows, r, 'nap_account_code')}`)
      .filter((s) => !NRA_CODES.has(s.split(' -> ')[1] ?? ''));
    expect(bad).toEqual([]); // К4; ADR-012 §1 "сочи точно една сметка на НАП"
  });
});

describe('К5: a subaccount with empty account_type and nap_account_code takes its parent values', () => {
  test('К5: the parent of every lowest-level account with empty values has them', () => {
    const { rows } = load();
    const codes = byCode(rows);
    const bad: string[] = [];
    for (const r of leaves(rows)) {
      for (const col of ['account_type', 'nap_account_code'] as const) {
        if ((r[col] ?? '') !== '') continue;
        const parent = codes.get(r.parent_code ?? '');
        if (!parent || (parent[col] ?? '') === '') bad.push(`${r.code} ${col}`);
      }
    }
    expect(bad).toEqual([]); // К5 "родителят ѝ (по parent_code) ги има"
  });

  test('К5: a subaccount with empty values gets exactly its parent values', () => {
    const { rows } = load();
    const codes = byCode(rows);
    for (const r of rows.filter((x) => x.parent_code !== '' && x.account_type === '' && x.nap_account_code === '')) {
      const parent = codes.get(r.parent_code ?? '');
      expect(effective(rows, r, 'account_type')).toBe(parent?.account_type); // К5 "тестът дава на подсметката стойностите на родителя"
      expect(effective(rows, r, 'nap_account_code')).toBe(parent?.nap_account_code); // К5
    }
  });
});

describe('К6: codes and ids are unique, ids are UUIDs, parent_code points to a code in the file', () => {
  test('К6: no code repeats', () => {
    const { rows } = load();
    const codes = rows.map((r) => r.code);
    expect(codes.filter((c, i) => codes.indexOf(c) !== i)).toEqual([]); // К6 "нито код ... се повтаря"
  });

  test('К6: no id repeats', () => {
    const { rows } = load();
    const ids = rows.map((r) => (r.id ?? '').toLowerCase());
    expect(ids.filter((c, i) => ids.indexOf(c) !== i)).toEqual([]); // К6 "нито ... id се повтаря"
  });

  test('К6: every id is a valid UUID', () => {
    const { rows } = load();
    expect(rows.filter((r) => !UUID.test(r.id ?? '')).map((r) => `${r.code} ${r.id}`)).toEqual([]); // К6 "всяко id е валиден UUID"
  });

  test('К6: every parent_code points to another code in the file', () => {
    const { rows } = load();
    const codes = byCode(rows);
    const bad = rows
      .filter((r) => (r.parent_code ?? '') !== '')
      .filter((r) => !codes.has(r.parent_code ?? '') || r.parent_code === r.code)
      .map((r) => `${r.code} -> ${r.parent_code}`);
    expect(bad).toEqual([]); // К6 "всеки parent_code сочи код от файла"
  });
});

describe('К7: 501 to 504, the euro accounts', () => {
  test('К7: 501 is "Каса в основна валута"', () => {
    expect(byCode(load().rows).get('501')?.name).toBe('Каса в основна валута'); // К7; Discovery 2 "Сметкопланът"
  });

  test('К7: 503 is "Разплащателна сметка в основна валута"', () => {
    expect(byCode(load().rows).get('503')?.name).toBe('Разплащателна сметка в основна валута'); // К7; task table, name
  });

  test('К7: 502 and 504 are for the other currencies, not the base one', () => {
    const codes = byCode(load().rows);
    for (const code of ['502', '504']) {
      const name = codes.get(code)?.name ?? '';
      expect(name, `name of ${code}`).toMatch(/валут/i); // К7 "502 и 504 са за другите валути"
      expect(name, `name of ${code}`).not.toMatch(/основна валута/i); // К7: the base currency is 501 and 503
    }
  });

  test('К7: 501, 502, 503 and 504 are active', () => {
    const { rows } = load();
    const codes = byCode(rows);
    for (const code of ['501', '502', '503', '504']) {
      const row = codes.get(code);
      expect(row, `row ${code}`).toBeDefined();
      if (row) expect(effective(rows, row, 'account_type'), `account_type of ${code}`).toBe('active'); // К7 "четирите са active"
    }
  });
});

describe('К8: analytics', () => {
  test('К8: every row has analytics counterparty, employee, vehicle or none', () => {
    const { rows } = load();
    expect(rows.filter((r) => !ANALYTICS.includes(r.analytics ?? '')).map((r) => `${r.code} ${r.analytics}`)).toEqual([]); // К8
  });

  test('К8: 401 and 411 are counterparty', () => {
    const codes = byCode(load().rows);
    expect(codes.get('401')?.analytics).toBe('counterparty'); // К8; task table "counterparty за 401"
    expect(codes.get('411')?.analytics).toBe('counterparty'); // К8
  });
});

describe('К9: source', () => {
  test('К9: every row has a source', () => {
    const { rows } = load();
    expect(rows.filter((r) => (r.source ?? '') === '').map((r) => r.code)).toEqual([]); // К9 "всеки ред го има"
  });

  test('К9: every source names where the row comes from (БАЛАНС) and where the NAP code comes from (НАП)', () => {
    const { rows } = load();
    // К9 "сочи откъде са редът и кодът по НАП"; task table example "balans.bg, сметкоплан; НАП, SAF-T V1.0.3, NRA_Nom_Accounts"
    expect(rows.filter((r) => !/balans|баланс/i.test(r.source ?? '')).map((r) => r.code)).toEqual([]);
    expect(rows.filter((r) => !/НАП|NRA/i.test(r.source ?? '')).map((r) => r.code)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The NAP chart of accounts for SAF-T: sheet NRA_Nom_Accounts of SAF-T_BG_Structure_Definition V1.0.3 (nra.bg),
// 360 accounts, code and name. Source: the CSV "Сметкопланът на НАП за SAF-T" attached to INV-77, pasted in full by
// Yoan in his answer in Linear (01.12.2026). Public nomenclature, not company data (INV-77 Agent notes).
// Copied as given, names included (138 with "//", 913 with a Latin "M"). It lives in this test file because the role
// guard does not let the test author write packages/db/test-fixtures/ (Yoan's fallback). The implementer picks the
// NAP code of each account from this list; it must not be edited.
export type NraAccount = { code: string; name: string };

export const NRA_NOM_ACCOUNTS: readonly NraAccount[] = [
  // Раздел 1: Сметки за капитал и заеми
  { code: '101', name: 'Основен капитал, изискващ регистрация' },
  { code: '102', name: 'Капитал, неизискващ регистрация' },
  { code: '103', name: 'Ликвидационен капитал при несъстоятелност и ликвидация' },
  { code: '104', name: 'Капитал на предприятия с нестопанска дейност' },
  { code: '111', name: 'Законови резерви' },
  { code: '112', name: 'Резерви от последваща оценка на дълготрайни активи' },
  { code: '113', name: 'Резерви от последваща оценка на финансови инструменти' },
  { code: '114', name: 'Резерви от емисия на акции' },
  { code: '115', name: 'Резерви, свързани с капитал' },
  { code: '116', name: 'Обратно изкупени собствени акции' },
  { code: '117', name: 'Резерви, формирани от печалбата' },
  { code: '119', name: 'Други резерви' },
  { code: '121', name: 'Непокрита загуба от минали години' },
  { code: '122', name: 'Неразпределена печалба от минали години' },
  { code: '123', name: 'Печалби и загуби от текущата година' },
  { code: '124', name: 'Резултат при несъстоятелност и ликвидация' },
  { code: '125', name: 'Резултат от дейността на предприятия с нестопанска цел' },
  { code: '131', name: 'Пасив за остатъчно покритие' },
  { code: '132', name: 'Други застрахователни пасиви' },
  { code: '133', name: 'Пасив за възникнали щети' },
  { code: '134', name: 'Резерви за запасен фонд' },
  { code: '135', name: 'Резерви за презастраховане' },
  { code: '136', name: 'Други резерви по застрахователни договори' },
  { code: '137', name: 'Резерви на инвестиционни дружества' },
  { code: '138', name: 'Резерви на пенсионни дружества // Резерви за гарантиране на минимална доходност' },
  { code: '139', name: 'Активи по държани презастрахователни договори' },
  { code: '1391', name: 'Пенсионни резерви' },
  { code: '141', name: 'Банкноти за обращение' },
  { code: '142', name: 'Монети за обращение' },
  { code: '151', name: 'Получени краткосрочни заеми' },
  { code: '152', name: 'Получени дългосрочни заеми' },
  { code: '153', name: 'Кредитни карти' },
  { code: '154', name: 'Дългови инструменти' },
  { code: '156', name: 'Овърдрафт' },
  { code: '159', name: 'Други заеми и дългове' },
  { code: '161', name: 'Приети депозити в местна валута' },
  { code: '162', name: 'Приети депозити във валута' },
  { code: '171', name: 'Разплащателни сметки на клиенти в местна валута' },
  { code: '172', name: 'Набирателни сметки на бюджетните предприятия в местна валута' },
  { code: '173', name: 'Специални сметки на клиенти в местна валута' },
  { code: '174', name: 'Влогови сметки на клиенти в местна валута' },
  { code: '175', name: 'Сметки за жилищно строителство в местна валута' },
  { code: '176', name: 'Текущи сметки на бюджетните предприятия местна валута' },
  { code: '179', name: 'Други сметки на клиенти в местна валута' },
  { code: '181', name: 'Разплащателни сметки на клиенти във валута' },
  { code: '182', name: 'Набирателни сметки на бюджетните предприятия във валута' },
  { code: '183', name: 'Специални сметки на клиенти във валута' },
  { code: '184', name: 'Влогови сметки на клиенти във валута' },
  { code: '186', name: 'Текущи сметки на бюджетните предприятия във валута' },
  { code: '187', name: 'Бюджетни сметки на бюджетни предприятия във валута' },
  { code: '189', name: 'Други сметки на клиенти във валута' },
  { code: '191', name: 'Сметки на участници в пенсионното осигуряване' },
  { code: '192', name: 'Сметки на участници в здравното осигуряване' },
  { code: '193', name: 'Сметки на участници в други осигурителни фондове' },
  { code: '194', name: 'Пасиви по държани презастрахователни договори' },
  { code: '195', name: 'Пасив за остатъчно покритие' },
  { code: '196', name: 'Пасив за възникнали щети' },
  { code: '197', name: 'Заделени резерви като запасен фонд' },
  { code: '198', name: 'Други застрахователни резерви' },
  { code: '199', name: 'Активи по държани презастрахователни договори' },
  // Раздел 2: Сметки за дълготрайни активи
  { code: '2011', name: 'Земи (Терени)' },
  { code: '2012', name: 'Подобрения върху земите' },
  { code: '202', name: 'Сгради и конструкции' },
  { code: '203', name: 'Компютърна техника' },
  { code: '204', name: 'Съоръжения' },
  { code: '205', name: 'Машини и оборудване' },
  { code: '206', name: 'Транспортни средства' },
  { code: '207', name: 'Офис обзавеждане' },
  { code: '208', name: 'Подобрения на наети помещения' },
  { code: '2081', name: 'Активи за препродажба' },
  { code: '209', name: 'Други дълготрайни материални активи' },
  { code: '211', name: 'Продукти от развойна дейност' },
  { code: '212', name: 'Програмни продукти' },
  { code: '213', name: 'Права върху интелектуална собственост' },
  { code: '214', name: 'Права върху индустриална собственост' },
  { code: '219', name: 'Други нематериални дълготрайни активи' },
  { code: '221', name: 'Инвестиции в смесени предприятия' },
  { code: '222', name: 'Инвестиции в дъщерни и асоциирани предприятия' },
  { code: '223', name: 'Инвестиции в имоти (Инвестиционни имоти)' },
  { code: '224', name: 'Инвестиции във финансови активи, държани до настъпване на падеж' },
  { code: '225', name: 'Инвестиции във финансови активи, отчитани по амортизируема стойност' },
  { code: '226', name: 'Инвестиции във финансови активи, отчитани по справедлива стойност' },
  { code: '227', name: 'Предоставени дългосрочни заеми и вземания' },
  { code: '228', name: 'Инвестиции във финансови активи държани за търгуване' },
  { code: '229', name: 'Инвестиции в други дългосрочни финансови активи' },
  { code: '231', name: 'Положителна търговска репутация' },
  { code: '232', name: 'Отрицателна търговска репутация' },
  { code: '241', name: 'Амортизация на дълготрайни материални активи' },
  { code: '242', name: 'Амортизация на дълготрайни нематериални активи' },
  { code: '243', name: 'Амортизация на дълготрайни активи с право на ползване' },
  { code: '251', name: 'Корекция при обезценка на вземания' },
  { code: '252', name: 'Корекция при обезценка на други активи' },
  { code: '261', name: 'Провизии за покриване на рискови активи' },
  { code: '262', name: 'Провизии за вземания от продажби' },
  { code: '263', name: 'Други провизии' },
  { code: '271', name: 'Гори' },
  { code: '272', name: 'Трайни насаждения – плододаващи' },
  { code: '273', name: 'Трайни насаждения – неплододаващи' },
  { code: '274', name: 'Животни в основни стада' },
  { code: '279', name: 'Други дълготрайни биологични активи' },
  { code: '281', name: 'Земи (терени) с право на ползване' },
  { code: '282', name: 'Сгради и конструкции с право на ползване' },
  { code: '283', name: 'Транспортни средства с право на ползване' },
  { code: '284', name: 'Машини, съоръжения и оборудване с право на ползване' },
  { code: '285', name: 'Други дълготрайни материални активи с право на ползване' },
  { code: '286', name: 'Програмни продукти с право на ползване' },
  { code: '287', name: 'Други дълготрайни нематериални активи с право на ползване' },
  // Раздел 3: Сметки за стоково материални запаси
  { code: '301', name: 'Доставки' },
  { code: '302', name: 'Суровини/Материали' },
  { code: '303', name: 'Продукти' },
  { code: '304', name: 'Стоки' },
  { code: '311', name: 'Дребни продуктивни животни' },
  { code: '312', name: 'Птици – основни стада' },
  { code: '313', name: 'Пчелни семейства' },
  { code: '314', name: 'Млади животни' },
  { code: '315', name: 'Животни за угояване' },
  { code: '316', name: 'Животни за експериментални цели' },
  { code: '319', name: 'Други краткотрайни биологични активи' },
  // Раздел 4: Сметки за разчети
  { code: '401', name: 'Задължения към доставчици' },
  { code: '402', name: 'Вземания от доставчици по аванси' },
  { code: '403', name: 'Задължения към доставчици по търговски кредити' },
  { code: '404', name: 'Задължения към доставчици по доставки при определени условия' },
  { code: '405', name: 'Задължения към доставчици – свързани лица' },
  { code: '408', name: 'Нефактурирани аванси към доставчици' },
  { code: '409', name: 'Други задължения към доставчици' },
  { code: '411', name: 'Вземания от клиенти' },
  { code: '412', name: 'Задължения към клиенти по аванси' },
  { code: '413', name: 'Вземания от клиенти по търговски кредити' },
  { code: '414', name: 'Вземания от клиенти по продажби при определени условия' },
  { code: '415', name: 'Вземания от клиенти – свързани лица' },
  { code: '416', name: 'Нефактурирани аванси от клиенти' },
  { code: '417', name: 'Активи от застрахователни договори, остатъчно покритие' },
  { code: '419', name: 'Други вземания от клиенти' },
  { code: '421', name: 'Задължения към персонал' },
  { code: '422', name: 'Разчети с подотчетни лица' },
  { code: '423', name: 'Задължения по неизползвани отпуски' },
  { code: '424', name: 'Вземания от съучастия' },
  { code: '425', name: 'Задължения за съучастия' },
  { code: '426', name: 'Вземания по записани дялови вноски' },
  { code: '427', name: 'Задължения към съдружници във връзка с намаляване на капитал' },
  { code: '429', name: 'Други разчети с персонала и съдружниците' },
  { code: '431', name: 'Издадени преводи' },
  { code: '432', name: 'Получени преводи' },
  { code: '434', name: 'Неизравнени и неуточнени суми по преводи' },
  { code: '435', name: 'Преводи за изпълнение' },
  { code: '436', name: 'Разчети по преводи във валута' },
  { code: '438', name: 'Вътрешни разчети' },
  { code: '439', name: 'Други преводи' },
  { code: '441', name: 'Вземания по рекламации' },
  { code: '442', name: 'Вземания по липси и начети' },
  { code: '443', name: 'Ценови разлики по липси и начети' },
  { code: '444', name: 'Вземания по съдебни спорове' },
  { code: '445', name: 'Присъдени вземания' },
  { code: '446', name: 'Разчети свързани с картови транзакции' },
  { code: '447', name: 'Разчети свързани с банкомати и постерминали' },
  { code: '448', name: 'Разчети свързани деривати и пасив по лизингови договори IFRS 16' },
  { code: '449', name: 'Други разчети' },
  { code: '4491', name: 'Разноски, такси, застраховки, свързани с кредитна дейност' },
  { code: '4521', name: 'Разчети за годишен корпоративен данък' },
  { code: '4522', name: 'Разчети за авансов корпоративен данък' },
  { code: '4531', name: 'Начислен данък върху добавената стойност за покупките' },
  { code: '4532', name: 'Начислен данък върху добавената стойност за продажбите' },
  { code: '4536', name: 'Отложен данъчен кредит' },
  { code: '4537', name: 'Неизползван данъчен кредит' },
  { code: '4538', name: 'Данък върху добавената стойност за възстановяване' },
  { code: '4539', name: 'Данък върху добавената стойност за внасяне' },
  { code: '454', name: 'Разчети за данъци върху доходи на физически лица' },
  { code: '455', name: 'Разчети за данъци при източника' },
  { code: '456', name: 'Разчети за данъци върху разходите' },
  { code: '457', name: 'Разчети за акцизи' },
  { code: '458', name: 'Разчети с митници' },
  { code: '459', name: 'Други данъчни разчети с бюджета' },
  { code: '461', name: 'Разчети за задължително социално осигуряване' },
  { code: '462', name: 'Разчети за доброволно социално и здравно осигуряване' },
  { code: '463', name: 'Разчети за здравно осигуряване' },
  { code: '469', name: 'Други разчети с осигурители' },
  { code: '471', name: 'Разчети с Международния валутен фонд' },
  { code: '472', name: 'Разчети със Световната банка' },
  { code: '473', name: 'Разчети с други международни финансови институции' },
  { code: '474', name: 'Разчети по междуправителствени спогодби' },
  { code: '481', name: 'Разчети с чуждестранни кореспонденти' },
  { code: '482', name: 'Разчети с местни кореспонденти' },
  { code: '483', name: 'Разчети по предстоящо плащане' },
  { code: '484', name: 'Разчети по съзастраховане' },
  { code: '485', name: 'Вземания по регресни искове' },
  { code: '486', name: 'Разчети с презастрахователи' },
  { code: '487', name: 'Разчети със седанти' },
  { code: '491', name: 'Разчети с доверители' },
  { code: '492', name: 'Разчети за гаранции' },
  { code: '493', name: 'Разчети със собственици' },
  { code: '494', name: 'Разчети по отсрочени данъци' },
  { code: '495', name: 'Разчети по застраховане' },
  { code: '496', name: 'Разчети по лихви' },
  { code: '497', name: 'Провизии' },
  { code: '498', name: 'Други дебитори' },
  { code: '499', name: 'Други кредитори' },
  { code: '4991', name: 'Разчети с управлявани фондове' },
  // Раздел 5: Сметки за финансови средства
  { code: '501', name: 'Каса в местна валута' },
  { code: '502', name: 'Каса във валута' },
  { code: '503', name: 'Разплащателна сметки в местна валута' },
  { code: '504', name: 'Разплащателна сметка във валута' },
  { code: '505', name: 'Акредитиви' },
  { code: '506', name: 'Предоставени депозити' },
  { code: '507', name: 'Парични средства, заложени като обезпечение' },
  { code: '509', name: 'Други парични средства (в т ч ваучери и чекове)' },
  { code: '511', name: 'Финансови активи, отчитани по справедлива стойност в печалбата или загубата' },
  { code: '512', name: 'Финансови активи, държани до настъпване на падеж' },
  { code: '513', name: 'Краткосрочни заеми и вземания' },
  { code: '514', name: 'Финансови активи на разположение за продажба' },
  { code: '519', name: 'Други краткосрочни финансови активи (в т ч благородни метали)' },
  { code: '531', name: 'Предоставени краткосрочни заеми на предприятия' },
  { code: '532', name: 'Предоставени краткосрочни заеми на предприятия в просрочие' },
  { code: '533', name: 'Предоставени дългосрочни заеми на предприятия' },
  { code: '534', name: 'Предоставени дългосрочни заеми на предприятия в просрочие' },
  { code: '541', name: 'Предоставени краткосрочни заеми на граждани' },
  { code: '542', name: 'Предоставени краткосрочни заеми на граждани в просрочие' },
  { code: '543', name: 'Предоставени дългосрочни заеми на граждани' },
  { code: '544', name: 'Предоставени дългосрочни заеми на граждани в просрочие' },
  { code: '551', name: 'Предоставени краткосрочни заеми на банки' },
  { code: '552', name: 'Предоставени краткосрочни заеми на банки в просрочие' },
  { code: '553', name: 'Предоставени дългосрочни заеми на банки' },
  { code: '554', name: 'Предоставени дългосрочни заеми на банки в просрочие' },
  { code: '555', name: 'Предоставени заеми на бюджета' },
  // Раздел 6: Сметки за разходи
  { code: '60101', name: 'Разходи за суровини и основни материали за производство' },
  { code: '60102', name: 'Разходи за горива, вода и енергия за производство' },
  { code: '60103', name: 'Разходи за строителни материали, резервни части, работно облекло' },
  { code: '60104', name: 'Разходи за канцеларски материали, комунални разходи и консумативи за офиса' },
  { code: '60105', name: 'Разходи за други материали' },
  { code: '60201', name: 'Разходи за подизпълнители' },
  { code: '60202', name: 'Разходи за наем, включително оперативен лизинг' },
  { code: '60203', name: 'Разходи за транспорт' },
  { code: '60204', name: 'Разходи за наем на персонал, квалификация и преквалификация на персонал' },
  { code: '60205', name: 'Разходи за поддръжка на софтуер и хардуер' },
  { code: '60206', name: 'Разходи за консултантски, юридически и счетоводни услуги' },
  { code: '60207', name: 'Разходи за охрана, комуникационни услуги, абонаменти' },
  { code: '60208', name: 'Разходи за комисионни услуги' },
  { code: '60209', name: 'Разходи за застраховка' },
  { code: '60210', name: 'Разходи за реклама и маркетинг' },
  { code: '60211', name: 'Разходи за ремонт и поддръжка' },
  { code: '60212', name: 'Разходи за други външни услуги' },
  { code: '603', name: 'Разходи за амортизации' },
  { code: '604', name: 'Разходи за заплати (възнаграждения)' },
  { code: '605', name: 'Разходи за осигуровки' },
  { code: '60601', name: 'Разход за данъци при източника' },
  { code: '60602', name: 'Разход за данъци върху разходите' },
  { code: '60603', name: 'Разход за данъци по ЗМДТ' },
  { code: '60604', name: 'Разход за алтернативен данък' },
  { code: '60605', name: 'Други данъци' },
  { code: '607', name: 'Разходи за провизии' },
  { code: '6071', name: 'Разходи за специализирани резерви' },
  { code: '608', name: 'Разходи от последващи оценки на активи' },
  { code: '60901', name: 'Разходи за командировки' },
  { code: '60902', name: 'Разходи за глоби, санкции и неустойки' },
  { code: '60903', name: 'Отписани вземания и преоценки' },
  { code: '60904', name: 'Разходи без документ' },
  { code: '60905', name: 'Разходи за липси и брак на активи' },
  { code: '60906', name: 'Разходи за дарения' },
  { code: '60907', name: 'Разходи за квоти свързани с парникови газове' },
  { code: '60908', name: 'Балансова стойност на отписани дълготрайни активи' },
  { code: '60909', name: 'Други разходи' },
  { code: '611', name: 'Разходи за основна дейност' },
  { code: '612', name: 'Разходи за спомагателна дейност' },
  { code: '613', name: 'Разходи за придобиване на дълготрайни активи' },
  { code: '614', name: 'Административни разходи' },
  { code: '615', name: 'Разходи за продажби' },
  { code: '621', name: 'Разходи за лихви' },
  { code: '622', name: 'Разходи за провизиране на рискови активи' },
  { code: '623', name: 'Разходи от операции с финансови активи и инструменти' },
  { code: '624', name: 'Разходи от валутни операции' },
  { code: '625', name: 'Разходи от последващи оценки на финансови активи и инструменти' },
  { code: '629', name: 'Други финансови разходи' },
  { code: '651', name: 'Нефинансови разходи за бъдещи периоди' },
  { code: '652', name: 'Финансови разходи за бъдещи периоди' },
  { code: '661', name: 'Брутни възникнали щети' },
  { code: '662', name: 'Разходи за участие в резултата' },
  { code: '663', name: 'Разходи за уреждане на претенции по възникнали щети' },
  { code: '664', name: 'Аквизиционни разходи' },
  { code: '665', name: 'Разходи за превантивни мероприятия' },
  { code: '666', name: 'Загуби по обременителни договори' },
  { code: '667', name: 'Отписани вземания по застраховки, сключени предходни години' },
  { code: '668', name: 'Разходи за заделени пасиви за възникнали щети и пасиви за остатъчно покритие' },
  { code: '669', name: 'Други разходи по застрахователни договори' },
  { code: '671', name: 'Разходи за отстъпени премии на презастрахователи' },
  { code: '672', name: 'Разходи за освободени пасиви за възникнали щети и пасиви за остатъчно покритие - отстъпени' },
  { code: '679', name: 'Други застрахователни разходи от закупени презастрахователни договори' },
  { code: '681', name: 'Брутни възникнали щети' },
  { code: '682', name: 'Разходи за участие в резултата' },
  { code: '683', name: 'Разходи за уреждане на претенции по възникнали щети по активно презастраховане' },
  { code: '684', name: 'Очаквани аквизиционни разходи - отстъпени' },
  { code: '685', name: 'Разходи за заделени пасиви за възникнали щети и пасиви за остатъчно покритие по активно презастраховане' },
  { code: '689', name: 'Други разходи по активно презастраховане' },
  { code: '691', name: 'Разходи от отписване на кредитни експозиции' },
  { code: '692', name: 'Разходи от модификация на кредитни експозиции' },
  { code: '699', name: 'Извънредни разходи' },
  // Раздел 7: Сметки за приходи
  { code: '701', name: 'Приходи от продажби на продукти' },
  { code: '702', name: 'Приходи от продажби на стоки' },
  { code: '703', name: 'Приходи от продажби на услуги' },
  { code: '7031', name: 'Приходи от такси на фондове' },
  { code: '704', name: 'Приходи от наеми' },
  { code: '705', name: 'Приходи от продажби на дълготрайни активи' },
  { code: '706', name: 'Приходи от продажба на суровини/материали' },
  { code: '707', name: 'Приходи от последваща оценка на активи' },
  { code: '708', name: 'Приходи от финансирания' },
  { code: '709', name: 'Други приходи от дейността' },
  { code: '721', name: 'Приходи от лихви' },
  { code: '722', name: 'Приходи от съучастия' },
  { code: '723', name: 'Приходи от операции с финансови активи и инструменти' },
  { code: '724', name: 'Приходи от валутни операции' },
  { code: '725', name: 'Приходи от последващи оценки на финансови активи и инструменти' },
  { code: '726', name: 'Приходи от такси' },
  { code: '727', name: 'Приходи от комисионни' },
  { code: '728', name: 'Приходи от реинтегрирани провизии' },
  { code: '729', name: 'Други финансови приходи' },
  { code: '751', name: 'Нефинансови приходи за бъдещи периоди' },
  { code: '752', name: 'Финансови приходи за бъдещи периоди' },
  { code: '753', name: 'Финансиране за дълготрайни активи' },
  { code: '754', name: 'Финансиране на текущата дейност' },
  { code: '755', name: 'Приходи от субсидии' },
  { code: '761', name: 'Застрахователни приходи' },
  { code: '762', name: 'Приходи от застрахователни комисиони и такси' },
  { code: '763', name: 'Приходи по застраховане от минали години' },
  { code: '764', name: 'Приходи от регреси' },
  { code: '765', name: 'Приходи от освободени пасиви за възникнали щети и пасиви за остатъчно покритие' },
  { code: '769', name: 'Други застрахователни приходи' },
  { code: '771', name: 'Приходи от закупени презастрахователни договори' },
  { code: '772', name: 'Приходи от участие в резултата на презастрахователя' },
  { code: '773', name: 'Аквизиционни разходи - отстъпени' },
  { code: '774', name: 'Приходи от пасивно презастраховане от минали години' },
  { code: '775', name: 'Загуби от обременителни договори - отстъпени' },
  { code: '776', name: 'Приходи от заделени пасиви за възникнали щети и пасиви за остатъчно покритие - отстъпени' },
  { code: '779', name: 'Други приходи по пасивно презастраховане' },
  { code: '781', name: 'Приходи от презастрахователни премии' },
  { code: '782', name: 'Приходи от активно презастраховане от минали години' },
  { code: '783', name: 'Приходи от регреси по активно презастраховане' },
  { code: '784', name: 'Приходи от освободени пасиви за възникнали щети и пасиви за остатъчно покритие по активно презастраховане' },
  { code: '789', name: 'Други приходи по активно презастраховане' },
  { code: '791', name: 'Приходи от отписване на кредитни експозиции' },
  { code: '792', name: 'Приходи от модификация на кредитни експозиции' },
  { code: '799', name: 'Извънредни приходи' },
  // Раздел 9: Сметки за условни активи и пасиви
  { code: '911', name: 'Наети чужди активи' },
  { code: '912', name: 'Чужди материални активи, получени по консигнационен договор' },
  { code: '913', name: 'Mатериални активи, приети на съхранение' },
  { code: '914', name: 'Финансови активи, приети на съхранение' },
  { code: '921', name: 'Изписани непогасени вземания по кредитни сделки' },
  { code: '922', name: 'Условни вземания по кредитни сделки (задбалансови лихви, законови лихви, юрисконсулски възнаграждения)' },
  { code: '923', name: 'Операции за покупка / продажба на деривати - FX Spot, IRS, Flexible Forward' },
  { code: '924', name: 'Отчитане на разрешен неизползван овърдрафт' },
  { code: '925', name: 'Разрешен неизползван ангажимент' },
  { code: '926', name: 'Разрешена неизползвана кредитна линия' },
  { code: '927', name: 'Номинали Облигации' },
  { code: '981', name: 'Чужди материални и нематериални активи, получени като обезпечение' },
  { code: '982', name: 'Чужди финансови активи, получени като обезпечение' },
  { code: '983', name: 'Менителници или записи на заповед, получени като обезпечение' },
  { code: '984', name: 'Други условни активи' },
  { code: '989', name: 'Кореспондираща сметка за условни активи' },
  { code: '991', name: 'Собствени материални и нематериални активи, предоставени като обезпечение' },
  { code: '992', name: 'Собствени финансови активи, предоставени като обезпечение' },
  { code: '993', name: 'Менителници или записи на заповед, предоставени като обезпечение' },
  { code: '994', name: 'Други условни пасиви' },
  { code: '999', name: 'Кореспондираща сметка за условни пасиви' },
];
