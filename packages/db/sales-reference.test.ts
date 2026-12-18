// The reference data of the sales: the rows of document_kinds and vat_treatments, without a database. The rows of
// packages/db/reference/ are the agreed tables, the seed migration carries the same rows, and the two tables have one
// owner.
//
// packages/shared holds the kinds of documents (DOCUMENT_KINDS) and the schema of a treatment, but no list of the
// treatments: the agreed list of the treatments is written here. The kinds are compared with DOCUMENT_KINDS.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOCUMENT_KINDS } from '@invoicely/shared';
import { describe, expect, test } from 'vitest';
import { owners } from './owners.js';

const pkgDir = dirname(fileURLToPath(import.meta.url));

type Row = Record<string, unknown>;

function referenceRows(table: string): Row[] {
  return JSON.parse(readFileSync(join(pkgDir, 'reference', `${table}.json`), 'utf8')) as Row[];
}

// The rows the seed migration of `table` writes: the JSON between $json$ and $json$ of its INSERT.
function seededRows(table: string): Row[] {
  const dir = join(pkgDir, 'migrations');
  const rows: Row[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(dir, file), 'utf8');
    const insert = new RegExp(`INSERT INTO app\\.${table}\\b[\\s\\S]*?\\$json\\$([\\s\\S]*?)\\$json\\$`, 'g');
    for (const m of sql.matchAll(insert)) rows.push(...(JSON.parse(m[1] ?? '[]') as Row[]));
  }
  return rows;
}

// The kinds of documents in force: code, title, direction (both, a sale, an expense), nap_doc_type_code.
const KINDS = [
  ['invoice', 'Фактура', 'both', '01'],
  ['debit_note', 'Дебитно известие', 'both', '02'],
  ['credit_note', 'Кредитно известие', 'both', '03'],
  ['protocol_117', 'Протокол по чл. 117', 'sale', '09'],
  ['sales_report', 'Отчет за продажбите', 'sale', '81'],
  ['customs_declaration', 'Митническа декларация', 'expense', '07'],
  ['other', 'Друг документ', 'expense', '09'],
  // Not a tax document: in no VAT journal, so with no code.
  ['proforma', 'Проформа', 'sale', null],
] as const;

// The kinds of counterparty a treatment is for.
const ALL = ['bg_company', 'eu_company', 'non_eu_company', 'person'];
const EU = ['eu_company'];
const NON_EU = ['non_eu_company'];
const BG = ['bg_company'];
const ABROAD = ['eu_company', 'non_eu_company'];

// The treatments in force: code, title, vatRateBp, legalBasis, "Иска ДДС номер" with the kind for VIES, the cell of the
// base and the cell of the tax in the VAT return, then what an e-invoice asks (the table of the spec „Фактура за
// продажба“, раздел „ДДС на реда: ставка или основание“): the VAT category of EN 16931, the code of the reason by VATEX
// and the kinds of counterparty a line may carry the treatment for. The two supplies to oneself go in no e-invoice.
const TREATMENTS = [
  ['sale_standard_20', '20%', 2000, null, false, null, { base: 11, vat: 21 }, 'S', null, ALL],
  ['sale_reduced_9', '9%', 900, null, false, null, { base: 13, vat: 24 }, 'S', null, ALL],
  ['sale_icd_goods', '0%: вътреобщностна доставка на стоки', 0, 'чл. 53, ал. 1 във връзка с чл. 7 ЗДДС', true, 'goods', { base: 15 }, 'K', 'VATEX-EU-IC', EU],
  // For every counterparty: the goods leave the EU, wherever the client is (ЗДДС чл. 28, т. 1; version 3, INV-297).
  ['sale_export_goods', '0%: износ на стоки извън ЕС', 0, 'чл. 28 ЗДДС', false, null, { base: 14 }, 'G', 'VATEX-EU-G', ALL],
  ['sale_eu_services', 'Без ДДС: услуга за фирма от ЕС', null, 'чл. 21, ал. 2 ЗДДС, обратно начисляване', true, 'services', { base: 17 }, 'AE', 'VATEX-EU-AE', EU],
  ['sale_non_eu_services', 'Без ДДС: услуга за клиент извън ЕС', null, 'чл. 21, ал. 2 ЗДДС', false, null, { base: 18 }, 'O', 'VATEX-EU-O', NON_EU],
  ['sale_exempt_housing_rent', 'Освободена: наем на жилище на физическо лице', null, 'чл. 45, ал. 4 ЗДДС', false, null, { base: 19 }, 'E', null, ['person']],
  ['sale_exempt_land_buildings', 'Освободена: земя и стари сгради', null, 'чл. 45, ал. 1 и 3 ЗДДС', false, null, { base: 19 }, 'E', null, ALL],
  ['sale_not_registered', 'Без ДДС: фирмата не е регистрирана по ДДС', null, 'чл. 113, ал. 9 ЗДДС', false, null, {}, 'O', null, ALL],
  // The supplies without VAT of the spec INV-297 (docs/research/prodazhba-bez-dds.md). A zero rate of глава трета is
  // E, not Z: Z carries no reason (BR-Z-10) and ЗДДС чл. 114, ал. 1, т. 12 asks for one.
  ['sale_zero_passengers', '0%: международен превоз на пътници', 0, 'чл. 29 ЗДДС', false, null, { base: 14 }, 'E', null, ALL],
  ['sale_zero_freight', '0%: международен превоз на стоки, спедиция, куриер', 0, 'чл. 30 ЗДДС', false, null, { base: 14 }, 'E', null, ALL],
  ['sale_zero_ships_aircraft', '0%: кораби и самолети в международни рейсове', 0, 'чл. 31 ЗДДС', false, null, { base: 14 }, 'E', null, ALL],
  ['sale_zero_non_union_goods', '0%: необщностни стоки и услугите по тях', 0, 'чл. 32 ЗДДС', false, null, { base: 14 }, 'E', null, ALL],
  ['sale_zero_work_on_exported_goods', '0%: работа по стоки, които напускат ЕС', 0, 'чл. 33 ЗДДС', false, null, { base: 14 }, 'E', null, ABROAD],
  ['sale_zero_intermediary', '0%: посредник по доставка с нулева ставка', 0, 'чл. 36 ЗДДС', false, null, { base: 14 }, 'E', null, ALL],
  ['sale_zero_import_services', '0%: услуги, свързани с внос', 0, 'чл. 36а ЗДДС', false, null, { base: 14 }, 'E', null, ALL],
  ['sale_exempt_health', 'Освободена: здравни услуги', null, 'чл. 39 ЗДДС', false, null, { base: 19 }, 'E', null, ALL],
  ['sale_exempt_social', 'Освободена: социални услуги и осигуряване', null, 'чл. 40 ЗДДС', false, null, { base: 19 }, 'E', null, ALL],
  ['sale_exempt_education', 'Освободена: образование, частни уроци, спорт', null, 'чл. 41 ЗДДС', false, null, { base: 19 }, 'E', null, ALL],
  ['sale_exempt_culture', 'Освободена: култура, билети за театър, музей, концерт', null, 'чл. 42 ЗДДС', false, null, { base: 19 }, 'E', null, ALL],
  ['sale_exempt_nonprofit', 'Освободена: нестопанска организация', null, 'чл. 44 ЗДДС', false, null, { base: 19 }, 'E', null, ALL],
  ['sale_exempt_credit', 'Освободена: кредит, лихва, лизинг', null, 'чл. 46, ал. 1, т. 1 ЗДДС', false, null, { base: 19 }, 'E', null, ALL],
  ['sale_exempt_financial', 'Освободена: плащания, сметки, валута, ценни книжа', null, 'чл. 46, ал. 1 ЗДДС', false, null, { base: 19 }, 'E', null, ALL],
  ['sale_exempt_insurance', 'Освободена: застраховане', null, 'чл. 47 ЗДДС', false, null, { base: 19 }, 'E', null, ALL],
  ['sale_exempt_gambling', 'Освободена: хазарт', null, 'чл. 48 ЗДДС', false, null, { base: 19 }, 'E', null, ALL],
  ['sale_exempt_postal', 'Освободена: пощенски марки и универсална пощенска услуга', null, 'чл. 49 ЗДДС', false, null, { base: 19 }, 'E', null, ALL],
  ['sale_exempt_without_credit', 'Освободена: стока, по която не е ползван данъчен кредит', null, 'чл. 50, ал. 1 ЗДДС', false, null, { base: 19 }, 'E', null, ALL],
  ['sale_reverse_waste', 'Обратно начисляване: отпадъци и услуги по тях', null, 'обратно начисляване по чл. 163а, ал. 2 ЗДДС', true, null, { base: 11 }, 'AE', 'VATEX-EU-AE', BG],
  ['sale_reverse_grain', 'Обратно начисляване: зърно и маслодайни култури', null, 'обратно начисляване по чл. 163а, ал. 2 ЗДДС', true, null, { base: 11 }, 'AE', 'VATEX-EU-AE', BG],
  // „Друго основание…“: one of each kind; the ground is the text the person writes on the document.
  ['sale_other_zero', '0%: друго основание', 0, null, false, null, { base: 14 }, 'E', null, ALL],
  ['sale_other_abroad', 'Без ДДС: друго място на изпълнение в чужбина', null, null, false, null, { base: 18 }, 'O', null, ALL],
  ['sale_other_exempt', 'Освободена: друго основание', null, null, false, null, { base: 19 }, 'E', null, ALL],
  ['sale_other_reverse', 'Обратно начисляване: друго основание', null, null, true, null, { base: 11 }, 'AE', 'VATEX-EU-AE', BG],
  ['self_supply_goods', '20%: стока за лични нужди', 2000, 'чл. 6, ал. 3 ЗДДС', false, null, { base: 11, vat: 23 }, null, null, []],
  ['self_supply_services', '20%: услуга за лични нужди', 2000, 'чл. 9, ал. 3 ЗДДС', false, null, { base: 11, vat: 23 }, null, null, []],
] as const;

// The codes of UNCL5305 EN 16931 takes for the VAT category (BR-CL-17 and BR-CL-18 of its validation artefacts
// 1.3.17), and the codes of VATEX among them that the treatments use (BR-CL-22), read on 16.12.2026.
const EN16931_CATEGORIES = ['AE', 'L', 'M', 'E', 'S', 'Z', 'G', 'O', 'K', 'B'];
const VATEX_CODES = ['VATEX-EU-G', 'VATEX-EU-O', 'VATEX-EU-IC', 'VATEX-EU-AE'];

// The columns a row got after its seed migration was written, with what the migration that added them gives a row
// that was there already.
const ADDED_LATER = { en16931_category: null, exemption_reason_code: null, counterparty_types: [] };

// The three treatments taken from the law, not from the accountant's table of the categories: their approved_by says
// they wait for a confirmation.
const BY_THE_LAW = ['sale_reduced_9', 'sale_not_registered', 'self_supply_services'];
// The rows of the spec INV-297: the cases of docs/research/prodazhba-bez-dds.md that Yoan took, and the export of goods
// for every counterparty.
const OF_INV_297 = (r: Row): boolean => String(r['source']).startsWith('Спецификация „Черновата с „От / До“');
// „Друго основание…“: its ground is the text of the document, not of the row.
const isFree = (r: Row): boolean => String(r['code']).startsWith('sale_other_');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('document_kinds has the eight agreed kinds', () => {
  const rows = referenceRows('document_kinds');
  const inForce = rows.filter((r) => r['superseded_by_id'] === null);

  test('the eight kinds in force with their title, direction and code by ППЗДДС', () => {
    expect(inForce.map((r) => [r['code'], r['title'], r['direction'], r['nap_doc_type_code']]).sort()).toEqual(KINDS.map((k) => [...k]).sort());
  });

  test('every kind is a kind of DOCUMENT_KINDS of packages/shared; only `receipt` has no row yet', () => {
    const codes = inForce.map((r) => String(r['code']));
    expect(DOCUMENT_KINDS.filter((k) => !codes.includes(k))).toEqual(['receipt']);
    expect(codes.filter((c) => !(DOCUMENT_KINDS as readonly string[]).includes(c))).toEqual([]);
  });

  test('a version 2 is of a kind for one direction only and differs from the version 1 it corrects only in the word for the direction', () => {
    const same = (r: Row): Row => ({ ...r, id: null, version: null, supersedes_id: null, superseded_by_id: null, direction: null });
    const corrections = rows.filter((r) => r['version'] === 2);
    expect(corrections.map((r) => r['code']).sort()).toEqual(KINDS.filter((k) => k[2] !== 'both').map((k) => k[0]).sort());
    for (const r of corrections) {
      const corrected = rows.find((old) => old['id'] === r['supersedes_id']);
      expect(corrected === undefined ? undefined : same(corrected), String(r['code'])).toEqual(same(r));
      expect(corrected?.['direction'], String(r['code'])).not.toBe(r['direction']);
    }
  });
});

// The treatments of an expense are rows of the same table, next to the ones of a sale: their code says so.
const isOfExpense = (r: Row): boolean => String(r['code']).startsWith('expense_');

describe('vat_treatments has the five treatments of an expense', () => {
  const rows = referenceRows('vat_treatments').filter(isOfExpense);
  const inForce = rows.filter((r) => r['superseded_by_id'] === null);

  test('20%, 9%, 0%, reverse charge and without VAT: the code, the title, the rate and whether a protocol under чл. 117 is asked', () => {
    expect(inForce.map((r) => [r['code'], r['title'], r['rate_bp'], r['requires_protocol_117']])).toEqual([
      ['expense_standard_20', '20%', 2000, false],
      ['expense_reduced_9', '9%', 900, false],
      ['expense_zero_0', '0%', 0, false],
      ['expense_reverse_charge', 'Обратно начисляване', null, true],
      ['expense_no_vat', 'Без ДДС', null, false],
    ]);
  });

  test('the tax credit and the cells of the return are not decided here, and no line of a sale may carry one', () => {
    for (const r of rows) {
      expect([r['credit'], r['cells'], r['counterparty_types'], r['en16931_category']], String(r['code'])).toEqual(['none', {}, [], null]);
    }
  });

  // An expense may be dated before 2026 (an invoice of 2025 received now). The five rates are the ones of ЗДДС, чл. 66
  // as they stand from 01.01.2025, when 9% for restaurants and catering and 0% for bread and flour ended; the five rows
  // name no such supply.
  test('a version 2 corrects only the first day of the version 1: 01.01.2025, and its source says why', () => {
    const same = (r: Row): Row => ({ ...r, id: null, version: null, supersedes_id: null, superseded_by_id: null, source: null, valid_from: null });
    const corrections = rows.filter((r) => r['version'] === 2);
    expect(corrections.map((r) => [r['code'], r['valid_from'], r['valid_to']])).toEqual(inForce.map((r) => [r['code'], '2025-01-01', null]));
    for (const r of corrections) {
      const corrected = rows.find((old) => old['id'] === r['supersedes_id']);
      expect(corrected === undefined ? undefined : same(corrected), String(r['code'])).toEqual(same(r));
      expect(String(r['source']).startsWith(String(corrected?.['source'])), String(r['code'])).toBe(true);
      expect(String(r['source']), String(r['code'])).toContain('01.01.2025');
    }
  });
});

describe('vat_treatments has the agreed rows of a sale with their cells', () => {
  const rows = referenceRows('vat_treatments').filter((r) => !isOfExpense(r));
  const inForce = rows.filter((r) => r['superseded_by_id'] === null);

  test('the treatments in force with the code, title, rate, ground, VAT number, VIES, cells and what an e-invoice asks', () => {
    expect(
      inForce
        .map((r) => [
          r['code'],
          r['title'],
          r['rate_bp'],
          r['legal_basis'],
          r['requires_vat_number'],
          r['vies_kind'],
          r['cells'],
          r['en16931_category'],
          r['exemption_reason_code'],
          r['counterparty_types'],
        ])
        .sort(),
    ).toEqual(TREATMENTS.map((t) => [...t]).sort());
  });

  test('every category and every code of a reason is in the code lists of EN 16931', () => {
    for (const r of rows) {
      if (r['en16931_category'] !== null) expect(EN16931_CATEGORIES, String(r['code'])).toContain(r['en16931_category']);
      if (r['exemption_reason_code'] !== null) expect(VATEX_CODES, String(r['code'])).toContain(r['exemption_reason_code']);
    }
  });

  test('a supply without VAT has its ground as a text: an e-invoice asks for the text or the code of the reason', () => {
    for (const r of inForce) {
      if (['E', 'AE', 'K', 'G', 'O'].includes(String(r['en16931_category']))) expect(r['legal_basis'] === null, String(r['code'])).toBe(isFree(r));
    }
  });

  test('a version 2 differs from the version 1 it corrects only in what an e-invoice asks and in its source', () => {
    const same = (r: Row): Row => ({ ...r, id: null, version: null, supersedes_id: null, superseded_by_id: null, source: null, ...ADDED_LATER });
    const corrections = rows.filter((r) => r['version'] === 2);
    // The rows of the table of the categories that were there before the e-invoice: the rows of INV-297 came with it.
    const before = new Set(rows.filter((r) => r['version'] === 1 && !OF_INV_297(r)).map((r) => r['code']));
    expect(corrections.map((r) => r['code'])).toEqual(TREATMENTS.filter((t) => t[7] !== null && before.has(t[0])).map((t) => t[0]));
    for (const r of corrections) {
      const corrected = rows.find((old) => old['id'] === r['supersedes_id']);
      expect(corrected === undefined ? undefined : same(corrected), String(r['code'])).toEqual(same(r));
      expect(String(r['source']).startsWith(String(corrected?.['source'])), String(r['code'])).toBe(true);
    }
  });

  test('for a sale the credit is none, no protocol under чл. 117 is asked and the code for SAF-T is empty', () => {
    for (const r of rows) {
      expect([r['credit'], r['requires_protocol_117'], r['saft_tax_code']], String(r['code'])).toEqual(['none', false, null]);
    }
  });

  test('approved_by names the table of the categories or the spec INV-297, or for the three by the law says they wait for a confirmation', () => {
    for (const r of rows) {
      const approved = String(r['approved_by']);
      if (BY_THE_LAW.includes(String(r['code']))) expect(approved, String(r['code'])).toMatch(/^по закона \(ЗДДС .*\), чака потвърждение в INV-72$/);
      else if (OF_INV_297(r)) expect(approved, String(r['code'])).toBe('Йоан, спецификация INV-297');
      else expect(approved, String(r['code'])).toBe('Константин, Правила за категориите');
    }
  });
});

describe('the common columns of the two tables', () => {
  for (const table of ['document_kinds', 'vat_treatments']) {
    test(`every row of ${table} is from 01.01.2026 (a corrected treatment of an expense from 01.01.2025) without an end, with a fixed id and a source; a version corrects the one before it of its code`, () => {
      const rows = referenceRows(table);
      const byId = new Map(rows.map((r) => [r['id'], r]));
      for (const r of rows) {
        const from = table === 'vat_treatments' && isOfExpense(r) && r['version'] === 2 ? '2025-01-01' : '2026-01-01';
        expect([r['valid_from'], r['valid_to']], String(r['code'])).toEqual([from, null]);
        expect(String(r['id'])).toMatch(UUID);
        expect(String(r['source']).trim()).not.toBe('');
        if (r['version'] === 1) expect(r['supersedes_id'], String(r['code'])).toBeNull();
        else {
          const corrected = byId.get(r['supersedes_id']);
          expect([corrected?.['code'], corrected?.['version'], corrected?.['superseded_by_id']], String(r['code'])).toEqual([r['code'], Number(r['version']) - 1, r['id']]);
        }
        if (r['superseded_by_id'] !== null) expect(byId.get(r['superseded_by_id'])?.['supersedes_id'], String(r['code'])).toBe(r['id']);
      }
      expect(new Set(rows.map((r) => r['id'])).size).toBe(rows.length);
      expect(new Set(rows.map((r) => `${String(r['code'])} ${String(r['version'])}`)).size).toBe(rows.length);
      // One version of a code is in force.
      const inForce = rows.filter((r) => r['superseded_by_id'] === null).map((r) => r['code']);
      expect(new Set(inForce).size).toBe(inForce.length);
    });

    test(`the seed migrations of ${table} write the rows of reference/${table}.json`, () => {
      const seeded = new Map(seededRows(table).map((r) => [String(r['id']), r]));
      const file = referenceRows(table);
      expect([...seeded.keys()].sort()).toEqual(file.map((r) => String(r['id'])).sort());
      // A later migration points a corrected row to its correction (superseded_by_id), the one thing it may change.
      for (const row of file) {
        const columns = table === 'vat_treatments' ? ADDED_LATER : {};
        expect({ ...columns, ...seeded.get(String(row['id'])), superseded_by_id: row['superseded_by_id'] }, String(row['id'])).toEqual(row);
      }
    });
  }
});

describe('the owner of the two tables', () => {
  const ownersOf = (table: string): string[] =>
    Object.entries(owners as Readonly<Record<string, readonly string[]>>).filter(([, tables]) => tables.includes(table)).map(([owner]) => owner);

  test('owners.ts has document_kinds and vat_treatments at documents', () => {
    expect(ownersOf('document_kinds')).toEqual(['documents']);
    expect(ownersOf('vat_treatments')).toEqual(['documents']);
  });
});
