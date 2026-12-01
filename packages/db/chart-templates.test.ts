// INV-77: the draft of the БАЛАНС chart of accounts with its mapping to the chart of НАП,
// packages/db/reference/chart_templates.csv. One test (or more) per criterion К1-К9, each with its number in the name.
// К10 is the task summary (no test); К11 is e2e/chart-templates-draft.test.mjs (git diff against main).
//
// Sources: the task's criteria, its column table ("Какво правим"), the list "Сметкопланът на БАЛАНС" (217 accounts,
// balans.bg, version 180, read on 01.12.2026), the list "Сметкопланът на НАП" (packages/db/test/nra-nom-accounts.ts),
// Agent notes "Решения от 01.12.2026", ADR-012 §1, ADR-003 §4 and §9, ADR-006 §2, Discovery 2 "Сметкопланът".
//
// The task gives no code contract: the unit under test is the file itself. The CSV is read as RFC 4180 (comma
// separated, fields with commas or quotes in double quotes), with a header row of the column names of the task table.
import { describe, expect, test } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NRA_NOM_ACCOUNTS } from './test/nra-nom-accounts.js';

const pkgDir = dirname(fileURLToPath(import.meta.url));
const CSV_PATH = join(pkgDir, 'reference', 'chart_templates.csv'); // К1 "packages/db/reference/chart_templates.csv"

// The column table of "Какво правим": id, code, name, parent_code, account_type, nap_account_code, analytics, source,
// and the common version columns of ADR-006 §2 named in its last row.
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

// Agent notes, "Решения от 01.12.2026": "`source` на всеки ред: „balans.bg, сметкоплан (версия 180, прочетен на
// 01.12.2026); НАП, SAF-T V1.0.3, NRA_Nom_Accounts“".
const SOURCE = 'balans.bg, сметкоплан (версия 180, прочетен на 01.12.2026); НАП, SAF-T V1.0.3, NRA_Nom_Accounts';

// The list "Сметкопланът на БАЛАНС" of the task, code and name, in its order. Three names differ from the site, by К1:
// 501 and 503 by К7 (and Discovery 2 "Сметкопланът"), 913 with a Cyrillic "М" (U+041C) instead of the Latin "M".
// 292 keeps the "…" of the site (Agent notes: "остави го така").
const BALANS: ReadonlyArray<readonly [code: string, name: string]> = [
  // Раздел 1, група 10
  ['101', 'Основен капитал, изискващ регистрация'],
  ['102', 'Капитал, неизискващ регистрация (за консорциуми и дружества по ЗЗД)'],
  ['103', 'Ликвидационен капитал при несъстоятелност и ликвидация'],
  ['104', 'Капитал на предприятия с нестопанска дейност'],
  // група 11
  ['111', 'Законови резерви'],
  ['112', 'Резерв от последващи оценки на дълготрайни активи'],
  ['113', 'Резерв от последващи оценки на финансови инструменти'],
  ['114', 'Резерв от емисия на акции'],
  ['115', 'Резерви, свързани с капитал'],
  ['116', 'Обратно изкупени собствени акции'],
  ['117', 'Резерви, формирани от печалба'],
  ['119', 'Други резерви'],
  // група 12
  ['121', 'Непокрита загуба от минали години'],
  ['122', 'Неразпределена печалба от минали години'],
  ['123', 'Печалби и загуби от текущата година'],
  ['124', 'Резултат при несъстоятелност и ликвидация'],
  ['125', 'Резултат от дейността на предприятия с нестопанска цел'],
  // група 15
  ['151', 'Получени краткосрочни заеми'],
  ['152', 'Получени дългосрочни заеми'],
  ['153', 'Задължения по кредитни карти'],
  ['154', 'Дългови инструменти'],
  ['156', 'Овърдрафт'],
  ['159', 'Други заеми и дългове'],
  // Раздел 2, група 20
  ['2011', 'Земи (Терени)'],
  ['2012', 'Подобрения върху земите'],
  ['202', 'Сгради и конструкции'],
  ['203', 'Компютърна техника'],
  ['204', 'Съоръжения'],
  ['205', 'Машини и оборудване'],
  ['206', 'Транспортни средства'],
  ['207', 'Офис обзавеждане'],
  ['209', 'Други дълготрайни материални активи'],
  // група 21
  ['211', 'Продукти от развойна дейност'],
  ['212', 'Програмни продукти'],
  ['213', 'Права върху интелектуална собственост'],
  ['214', 'Права върху индустриална собственост'],
  ['219', 'Други дълготрайни нематериални активи'],
  // група 22
  ['221', 'Инвестиции в дъщерни предприятия'],
  ['222', 'Инвестиции в асоциирани предприятия'],
  ['223', 'Инвестиции в смесени предприятия'],
  ['224', 'Инвестиции в имоти (Инвестиционни имоти)'],
  ['225', 'Инвестиции във финансови активи, държани до настъпване на падеж'],
  ['226', 'Инвестиции във финансови активи, отчитани по справедлива стойност в печалбата или загубата'],
  ['227', 'Предоставени дългосрочни заеми и вземания'],
  ['228', 'Инвестиции във финансови активи на разположение за продажба'],
  ['229', 'Инвестиции в други дългосрочни финансови активи'],
  // група 23
  ['231', 'Положителна търговска репутация'],
  ['232', 'Отрицателна търговска репутация'],
  // група 24
  ['2412', '(Натрупана) Амортизация на сгради и конструкции'],
  ['2413', '(Натрупана) Амортизация на компютърна техника'],
  ['2414', '(Натрупана) Амортизация на съоръжения'],
  ['2415', '(Натрупана) Амортизация на машини и оборудване'],
  ['2416', '(Натрупана) Амортизация на транспортни средства'],
  ['2417', '(Натрупана) Амортизация на офис обзавеждане'],
  ['2419', '(Натрупана) Амортизация на други дълготрайни материални активи'],
  ['2421', '(Натрупана) Амортизация на продукти от развойна дейност'],
  ['2422', '(Натрупана) Амортизация на програмни продукти'],
  ['2429', '(Натрупана) Амортизация на други дълготрайни нематериални активи'],
  ['2431', '(Натрупана) Амортизация на инвестиции в имоти (Инвестиционни имоти)'],
  ['2432', '(Натрупана) Амортизация на биологични активи'],
  ['2433', '(Натрупана) Амортизация на положителна репутация'],
  // група 25
  ['251', 'Корекция при обезценка на вземания'],
  ['252', 'Корекция при обезценка на други активи'],
  // група 27
  ['271', 'Гори'],
  ['272', 'Трайни насаждения – плододаващи'],
  ['273', 'Трайни насаждения – неплододаващи'],
  ['274', 'Животни в основни стада'],
  ['279', 'Други дълготрайни биологични активи'],
  // група 28
  ['281', 'Земи (терени) с право на ползване'],
  ['282', 'Сгради и конструкции с право на ползване'],
  ['283', 'Транспортни средства с право на ползване'],
  ['284', 'Машини, съоръжения и оборудване с право на ползване'],
  ['285', 'Други дълготрайни материални активи с право на ползване'],
  ['286', 'Програмни продукти с право на ползване'],
  ['287', 'Други дълготрайни нематериални активи с право на ползване'],
  // група 29
  ['291', '(Натрупана) Амортизация на земи (терени) с право на ползване'],
  ['292', '(Натрупана) Амортизация на сгради и конструкции с право на ползване…'], // "…" kept, Agent notes
  ['293', '(Натрупана) Амортизация на транспортни средства с право на ползване'],
  ['294', '(Натрупана) Амортизация на машини, съоръжения и оборудване с право на ползване'],
  ['295', '(Натрупана) Амортизация на други дълготрайни материални активи с право на ползване'],
  ['296', '(Натрупана) Амортизация на програмни продукти с право на ползване'],
  ['297', '(Натрупана) Амортизация на други дълготрайни нематериални активи с право на ползване'],
  // Раздел 3, група 30
  ['301', 'Доставки'],
  ['302', 'Суровини/Материали'],
  ['303', 'Продукти'],
  ['304', 'Стоки'],
  // група 31
  ['311', 'Дребни продуктивни животни'],
  ['312', 'Птици – основни стада'],
  ['313', 'Пчелни семейства'],
  ['314', 'Млади животни'],
  ['315', 'Животни за угояване'],
  ['316', 'Животни за експериментални цели'],
  ['319', 'Други краткотрайни биологични активи'],
  // Раздел 4, група 40
  ['401', 'Задължения към доставчици'],
  ['402', 'Вземания от доставчици по аванси'],
  ['403', 'Задължения към доставчици по търговски кредити'],
  ['404', 'Задължения към доставчици по доставки при определени условия'],
  ['405', 'Задължения към доставчици – свързани лица'],
  ['408', 'Нефактурирани аванси към доставчици'],
  ['409', 'Други задължения към доставчици'],
  // група 41
  ['411', 'Вземания от клиенти'],
  ['412', 'Задължения към клиенти по аванси'],
  ['413', 'Вземания от клиенти по търговски кредити'],
  ['414', 'Вземания от клиенти по продажби при определени условия'],
  ['415', 'Вземания от клиенти – свързани лица'],
  ['418', 'Нефактурирани аванси от клиенти'],
  ['419', 'Други вземания от клиенти'],
  // група 42
  ['421', 'Задължения към персонал'],
  ['422', 'Разчети с подотчетни лица'],
  ['423', 'Задължения по неизползвани отпуски'],
  ['424', 'Вземания от съучастия'],
  ['425', 'Задължения за съучастия'],
  ['426', 'Вземания по записани дялови вноски'],
  ['427', 'Задължения към съдружници във връзка с намаляване на капитал'],
  ['429', 'Други разчети с персонала и съдружниците'],
  // група 44
  ['441', 'Вземания по рекламации'],
  ['442', 'Вземания по липси и начети'],
  ['443', 'Ценови разлики по липси и начети'],
  ['444', 'Вземания по съдебни спорове'],
  ['445', 'Присъдени вземания'],
  // група 45
  ['4521', 'Разчети за Годишен корпоративен данък'],
  ['4522', 'Разчети за Авансов корпоративен данък'],
  ['4531', 'Начислен данък върху добавената стойност за покупките'],
  ['4532', 'Начислен данък върху добавената стойност за продажбите'],
  ['4536', 'Отложен данъчен кредит'],
  ['4537', 'Неизползван данъчен кредит'],
  ['4538', 'Данък върху добавената стойност за възстановяване'],
  ['4539', 'Данък върху добавената стойност за внасяне'],
  ['454', 'Разчети за данъци върху доходи на физически лица'],
  ['456', 'Разчети за акцизи'],
  ['457', 'Разчети с митници'],
  ['459', 'Данъчни разчети с бюджета'],
  // група 46
  ['461', 'Разчети за задължително социално осигуряване'],
  ['462', 'Разчети за доброволно социално и здравно осигуряване'],
  ['463', 'Разчети за здравно осигуряване'],
  ['469', 'Други разчети с осигурители'],
  // група 49
  ['491', 'Разчети с доверители'],
  ['492', 'Разчети за гаранции'],
  ['493', 'Разчети със собственици'],
  ['494', 'Разчети по отсрочени данъци'],
  ['495', 'Разчети по застраховане'],
  ['496', 'Разчети по лихви'],
  ['497', 'Провизии'],
  ['498', 'Други дебитори'],
  ['499', 'Други кредитори'],
  // Раздел 5, група 50
  ['501', 'Каса в основна валута'], // К7 (the site says "Каса в левове")
  ['502', 'Каса във валута'],
  ['503', 'Разплащателна сметка в основна валута'], // К7 (the site says "Разплащателна сметки в левове")
  ['504', 'Разплащателна сметка във валута'],
  ['505', 'Акредитиви'],
  ['506', 'Предоставени депозити'],
  ['507', 'Парични средства, заложени като обезпечение'],
  ['509', 'Други парични средства (в т.ч. ваучери и чекове)'],
  // група 51
  ['511', 'Финансови активи, отчитани по справедлива стойност в печалбата или загубата'],
  ['512', 'Финансови активи, държани до настъпване на падеж'],
  ['513', 'Краткосрочни заеми и вземания'],
  ['514', 'Финансови активи на разположение за продажба'],
  ['519', 'Други краткосрочни финансови активи (в т.ч. благородни метали)'],
  // Раздел 6, група 60
  ['601', 'Разходи за материали'],
  ['602', 'Разходи за външни услуги'],
  ['603', 'Разходи за амортизация'],
  ['604', 'Разходи за заплати (възнаграждения)'],
  ['605', 'Разходи за осигуровки'],
  ['606', 'Разходи за данъци, такси и други подобни плащания'],
  ['607', 'Разходи за провизии'],
  ['608', 'Разходи от последващи оценки на активи'],
  ['609', 'Други разходи'],
  // група 61
  ['611', 'Разходи за основна дейност'],
  ['612', 'Разходи за спомагателна дейност'],
  ['613', 'Разходи за придобиване на дълготрайни активи'],
  ['614', 'Административни разходи'],
  ['615', 'Разходи за продажби'],
  // група 62
  ['621', 'Разходи за лихви'],
  ['623', 'Разходи от операции с финансови активи и инструменти'],
  ['624', 'Разходи от валутни операции'],
  ['625', 'Разходи от последващи оценки на финансови активи и инструменти'],
  ['629', 'Други финансови разходи'],
  // група 65
  ['651', 'Нефинансови разходи за бъдещи периоди'],
  ['652', 'Финансови разходи за бъдещи периоди'],
  // Раздел 7, група 70
  ['701', 'Приходи от продажби на продукти'],
  ['702', 'Приходи от продажби на стоки'],
  ['703', 'Приходи от продажби на услуги'],
  ['704', 'Приходи от наеми'],
  ['705', 'Приходи от продажби на дълготрайни активи'],
  ['706', 'Приходи от продажба на суровини/материали'],
  ['707', 'Приходи от последваща оценка на активи'],
  ['708', 'Приходи от финансирания'],
  ['709', 'Други приходи от дейността'],
  // група 71
  ['711', 'Приходи от регламентирана дейност'],
  ['712', 'Приходи от членски внос'],
  ['713', 'Приходи от финансирания и дарения'],
  ['714', 'Други приходи'],
  // група 72
  ['721', 'Приходи от лихви'],
  ['722', 'Приходи от съучастия'],
  ['723', 'Приходи от операции с финансови активи и инструменти'],
  ['724', 'Приходи от валутни операции'],
  ['725', 'Приходи от последващи оценки на финансови активи и инструменти'],
  ['729', 'Други финансови приходи'],
  // група 75
  ['751', 'Нефинансови приходи за бъдещи периоди'],
  ['752', 'Финансови приходи за бъдещи периоди'],
  ['753', 'Финансиране за дълготрайни активи'],
  ['754', 'Финансиране на текущата дейност'],
  // Раздел 9, група 91
  ['911', 'Наети чужди активи'],
  ['912', 'Чужди материални активи, получени по консигнационен договор'],
  ['913', 'Материални активи, приети на съхранение'], // К1: Cyrillic "М" (U+041C); the site has a Latin "M"
  ['914', 'Финансови активи, приети на съхранение'],
  // група 98
  ['981', 'Чужди материални и нематериални активи, получени като обезпечение'],
  ['982', 'Чужди финансови активи, получени като обезпечение'],
  ['983', 'Менителници или записи на заповед, получени като обезпечение'],
  ['984', 'Други условни активи'],
  ['985', 'Активи и инвентар, отчетени като разход'],
  ['989', 'Кореспондираща сметка за условни активи'],
  // група 99
  ['991', 'Собствени материални и нематериални активи, предоставени като обезпечение'],
  ['992', 'Собствени финансови активи, предоставени като обезпечение'],
  ['993', 'Менителници или записи на заповед, предоставени като обезпечение'],
  ['994', 'Други условни пасиви'],
  ['999', 'Кореспондираща сметка за условни пасиви'],
];

// ---------------------------------------------------------------------------------------------------------------
// Reading the file

const BOM = [0xef, 0xbb, 0xbf];

function readBytes(): Buffer {
  expect(existsSync(CSV_PATH), `${CSV_PATH} is missing`).toBe(true);
  return readFileSync(CSV_PATH);
}

// RFC 4180: comma separated, CRLF or LF line ends, double-quoted fields with "" for a quote inside.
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

function readTable(): { header: string[]; rows: Row[] } {
  const bytes = readBytes();
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes); // strips the BOM
  const [header = [], ...records] = parseCsv(text);
  const rows = records.map((rec) => {
    const row = {} as Row;
    for (const col of COLUMNS) {
      const at = header.indexOf(col);
      row[col] = at >= 0 ? (rec[at] ?? '') : '';
    }
    return row;
  });
  return { header, rows };
}

function byCode(rows: Row[]): Map<string, Row> {
  return new Map(rows.map((r) => [r.code, r]));
}

// К5 and ADR-012 §1 "Сметки": a subaccount with empty account_type and nap_account_code takes its parent's (by
// parent_code), up the chain. Returns the values the account has in effect.
function effective(row: Row, codes: Map<string, Row>): { accountType: string; napAccountCode: string } {
  let accountType = row.account_type;
  let napAccountCode = row.nap_account_code;
  let current: Row | undefined = row;
  const seen = new Set<string>();
  while ((accountType === '' || napAccountCode === '') && current && current.parent_code !== '' && !seen.has(current.code)) {
    seen.add(current.code);
    current = codes.get(current.parent_code);
    if (!current) break;
    if (accountType === '') accountType = current.account_type;
    if (napAccountCode === '') napAccountCode = current.nap_account_code;
  }
  return { accountType, napAccountCode };
}

// The lowest level: accounts that are no account's parent (ADR-012 §1 "на най-ниското ниво, което се ползва").
function leaves(rows: Row[]): Row[] {
  const parents = new Set(rows.map((r) => r.parent_code).filter((c) => c !== ''));
  return rows.filter((r) => !parents.has(r.code));
}

const ACCOUNT_TYPES = ['active', 'passive', 'bifunctional']; // К3; ADR-003 §9; ADR-012 §1 т. 1
const ANALYTICS = ['counterparty', 'employee', 'vehicle', 'none']; // К8; ADR-003 §9
const NAP_CODE = /^\d{3,5}$/; // К3 "от 3 до 5 цифри"; ADR-012 §1 "Сметки"
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i; // К6 "валиден UUID" (RFC 9562)

// ---------------------------------------------------------------------------------------------------------------
// К1

describe('К1: chart_templates.csv has the 217 accounts of БАЛАНС with the columns of the task', () => {
  test('К1: the list in this test is the 217 accounts of the task (sanity check of the expected data)', () => {
    expect(BALANS).toHaveLength(217); // К1 "точно 217 реда"; list header "217 сметки"
    expect(new Set(BALANS.map(([c]) => c)).size).toBe(217);
  });

  test('К1: packages/db/reference/chart_templates.csv exists', () => {
    expect(existsSync(CSV_PATH), `${CSV_PATH} is missing`).toBe(true); // К1
  });

  test('К1: the header has exactly the columns of the task table, each once', () => {
    const { header } = readTable();
    expect([...header].sort()).toEqual([...COLUMNS].sort()); // К1 "с колоните от таблицата горе"; ADR-006 §2
  });

  test('К1: exactly 217 data rows', () => {
    expect(readTable().rows).toHaveLength(217); // К1 "точно 217 реда с данни"
  });

  test('К1: the codes are the codes of the БАЛАНС list, no section or group rows', () => {
    const codes = readTable().rows.map((r) => r.code).sort();
    // К1 "Кодовете са същите като в списъка ... Редове за раздели и групи няма"; Agent notes: 4531, 2011 are accounts,
    // 453, 452, 201 do not exist.
    expect(codes).toEqual(BALANS.map(([c]) => c).sort());
  });

  test('К1: every name is the name of the list (501, 503 by К7; 913 with Cyrillic М; 292 with "…")', () => {
    const codes = byCode(readTable().rows);
    const wrong: string[] = [];
    for (const [code, name] of BALANS) {
      const got = codes.get(code)?.name;
      if (got !== name) wrong.push(`${code}: expected "${name}", got "${String(got)}"`);
    }
    expect(wrong).toEqual([]); // К1 "Имената са същите, с три изключения"
  });

  test('К1: 913 starts with the Cyrillic "М" (U+041C), not the Latin "M"', () => {
    const name = byCode(readTable().rows).get('913')?.name ?? '';
    expect(name.codePointAt(0)).toBe(0x041c); // К1 "в 913 първата буква е кирилско „М“"
  });

  test('К1: 292 keeps the "…" of the site', () => {
    const name = byCode(readTable().rows).get('292')?.name ?? '';
    expect(name.endsWith('…')).toBe(true); // Agent notes "Името на 292 завършва с „…“ ... остави го така"
  });

  test('К1: every row is version 1, valid from 2026-01-01, with empty valid_to, supersedes, superseded_by, approved_by', () => {
    const wrong = readTable()
      .rows.filter(
        (r) =>
          r.version !== '1' || // task table "version 1"
          r.valid_from !== '2026-01-01' || // task table "valid_from 2026-01-01"
          r.valid_to !== '' || // "valid_to, supersedes_id, superseded_by_id празни"
          r.supersedes_id !== '' ||
          r.superseded_by_id !== '' ||
          r.approved_by !== '', // "approved_by празно, докато Константин не потвърди"
      )
      .map((r) => r.code);
    expect(wrong).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К2

describe('К2: the file opens in Excel with readable Cyrillic', () => {
  test('К2: the file starts with the UTF-8 BOM EF BB BF', () => {
    expect([...readBytes().subarray(0, 3)]).toEqual(BOM); // К2 "файлът започва с BOM"
  });

  test('К2: the file is valid UTF-8', () => {
    const bytes = readBytes();
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(bytes)).not.toThrow(); // К2 "валиден UTF-8"
  });

  test('К2: "Каса в основна валута" reads as Cyrillic, with no mojibake "РљР°СЃР°"', () => {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(readBytes());
    expect(text).toContain('Каса в основна валута'); // К2
    expect(text).not.toContain('РљР°СЃР°'); // К2 "не „РљР°СЃР°“"
    expect(text.slice(1)).not.toContain('﻿'); // one BOM, at the start only
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К3

describe('К3: every lowest-level account has a type and a NAP code, own or inherited', () => {
  test('К3: account_type is active, passive or bifunctional on every lowest-level account', () => {
    const { rows } = readTable();
    const codes = byCode(rows);
    const wrong = leaves(rows)
      .filter((r) => !ACCOUNT_TYPES.includes(effective(r, codes).accountType))
      .map((r) => `${r.code}: "${effective(r, codes).accountType}"`);
    expect(rows.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]); // К3
  });

  test('К3: nap_account_code has 3 to 5 digits on every lowest-level account', () => {
    const { rows } = readTable();
    const codes = byCode(rows);
    const wrong = leaves(rows)
      .filter((r) => !NAP_CODE.test(effective(r, codes).napAccountCode))
      .map((r) => `${r.code}: "${effective(r, codes).napAccountCode}"`);
    expect(rows.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]); // К3
  });

  test('К3: a non-empty account_type or nap_account_code on any row has a valid value', () => {
    const wrong = readTable()
      .rows.filter(
        (r) => (r.account_type !== '' && !ACCOUNT_TYPES.includes(r.account_type)) || (r.nap_account_code !== '' && !NAP_CODE.test(r.nap_account_code)),
      )
      .map((r) => `${r.code}: ${r.account_type} ${r.nap_account_code}`);
    expect(wrong).toEqual([]); // К3; task table "account_type ... active, passive или bifunctional", "3 до 5 цифри"
  });

  test('К3: 503 maps to НАП 503 and is active (the example of the task and of ADR-012 §1)', () => {
    const row = byCode(readTable().rows).get('503');
    expect(row?.nap_account_code).toBe('503'); // task table example "nap_account_code ... 503"; ADR-012 §1 т. 1
    expect(row?.account_type).toBe('active'); // task table example "active"; ADR-012 §1 т. 1 "тип active"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К4

describe('К4: every nap_account_code is in the chart of НАП', () => {
  test('К4: the НАП list of the test has the 360 accounts of the task, each code once (sanity check)', () => {
    expect(NRA_NOM_ACCOUNTS).toHaveLength(360); // К4 "360-те сметки"
    expect(new Set(NRA_NOM_ACCOUNTS.map((a) => a.code)).size).toBe(360);
  });

  test('К4: every nap_account_code, own or inherited, is a code of NRA_Nom_Accounts', () => {
    const { rows } = readTable();
    const codes = byCode(rows);
    const nra = new Set(NRA_NOM_ACCOUNTS.map((a) => a.code));
    const used = rows.map((r) => [r.code, effective(r, codes).napAccountCode] as const).filter(([, nap]) => nap !== '');
    const wrong = used.filter(([, nap]) => !nra.has(nap)).map(([code, nap]) => `${code} -> ${nap}`);
    expect(used.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]); // К4 "всеки код го има там"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К5

describe('К5: a subaccount with an empty type and NAP code takes its parent\'s', () => {
  test('К5: the inheritance rule gives a subaccount the values of its parent (503/2 of ADR-012 §1)', () => {
    // ADR-012 §1 "Сметки": "503/3 за нова банкова сметка получава 503 и active". Synthetic rows: the rule of the test.
    const base: Row = Object.fromEntries(COLUMNS.map((c) => [c, ''])) as Row;
    const parent: Row = { ...base, code: '503', account_type: 'active', nap_account_code: '503' };
    const child: Row = { ...base, code: '503/2', parent_code: '503' };
    expect(effective(child, byCode([parent, child]))).toEqual({ accountType: 'active', napAccountCode: '503' });
  });

  test('К5: every row with empty account_type or nap_account_code has a parent that has them', () => {
    const { rows } = readTable();
    const codes = byCode(rows);
    const wrong = rows
      .filter((r) => r.account_type === '' || r.nap_account_code === '')
      .filter((r) => {
        const parent = codes.get(r.parent_code);
        const e = effective(r, codes);
        return r.parent_code === '' || !parent || e.accountType === '' || e.napAccountCode === '';
      })
      .map((r) => r.code);
    expect(rows.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]); // К5 "тогава родителят ѝ (по parent_code) ги има"
  });

  test('К5: parent_code is empty on every row (БАЛАНС has no subaccounts)', () => {
    const { rows } = readTable();
    const withParent = rows.filter((r) => r.parent_code !== '').map((r) => `${r.code} -> ${r.parent_code}`);
    expect(rows.length).toBeGreaterThan(0);
    expect(withParent).toEqual([]); // Agent notes "БАЛАНС няма подсметки, затова parent_code е празно на всеки ред"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К6

describe('К6: codes and ids are unique, ids are UUIDs, parent codes point into the file', () => {
  test('К6: no code repeats', () => {
    const codes = readTable().rows.map((r) => r.code);
    expect(codes.length).toBeGreaterThan(0);
    expect(codes.filter((c, i) => codes.indexOf(c) !== i)).toEqual([]); // К6 "нито код ... не се повтаря"
  });

  test('К6: no id repeats', () => {
    const ids = readTable().rows.map((r) => r.id.toLowerCase());
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((c, i) => ids.indexOf(c) !== i)).toEqual([]); // К6 "нито ... id се повтаря"
  });

  test('К6: every id is a valid UUID', () => {
    const { rows } = readTable();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => !UUID.test(r.id)).map((r) => `${r.code}: "${r.id}"`)).toEqual([]); // К6 "валиден UUID"
  });

  test('К6: every parent_code points to a code of the file', () => {
    const { rows } = readTable();
    const codes = new Set(rows.map((r) => r.code));
    const wrong = rows.filter((r) => r.parent_code !== '' && !codes.has(r.parent_code)).map((r) => `${r.code} -> ${r.parent_code}`);
    expect(rows.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]); // К6 "всеки parent_code сочи код от файла"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К7

describe('К7: 501 to 504 are the euro cash and bank accounts', () => {
  test('К7: 501 is "Каса в основна валута"', () => {
    expect(byCode(readTable().rows).get('501')?.name).toBe('Каса в основна валута'); // К7; Discovery 2 "Сметкопланът"
  });

  test('К7: 503 is "Разплащателна сметка в основна валута"', () => {
    expect(byCode(readTable().rows).get('503')?.name).toBe('Разплащателна сметка в основна валута'); // К7
  });

  test('К7: 502 and 504 are for the other currencies', () => {
    const codes = byCode(readTable().rows);
    expect(codes.get('502')?.name).toBe('Каса във валута'); // К7; БАЛАНС list 502
    expect(codes.get('504')?.name).toBe('Разплащателна сметка във валута'); // К7; БАЛАНС list 504
  });

  test('К7: 501, 502, 503 and 504 are active', () => {
    const codes = byCode(readTable().rows);
    expect(['501', '502', '503', '504'].map((c) => [c, codes.get(c)?.account_type])).toEqual([
      ['501', 'active'], // К7 "и четирите са active"
      ['502', 'active'],
      ['503', 'active'],
      ['504', 'active'],
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К8

describe('К8: analytics', () => {
  test('К8: every row is counterparty, employee, vehicle or none', () => {
    const { rows } = readTable();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => !ANALYTICS.includes(r.analytics)).map((r) => `${r.code}: "${r.analytics}"`)).toEqual([]); // К8
  });

  test('К8: 401 and 411 are counterparty', () => {
    const codes = byCode(readTable().rows);
    expect(codes.get('401')?.analytics).toBe('counterparty'); // К8; task table example "counterparty за 401"
    expect(codes.get('411')?.analytics).toBe('counterparty'); // К8
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К9

describe('К9: source', () => {
  test('К9: every row has the source of the row and of the НАП code', () => {
    const { rows } = readTable();
    expect(rows.length).toBeGreaterThan(0);
    // К9 "всеки ред го има и той сочи откъде са редът и кодът по НАП"; the exact text is in Agent notes.
    expect(rows.filter((r) => r.source !== SOURCE).map((r) => `${r.code}: "${r.source}"`)).toEqual([]);
  });
});
