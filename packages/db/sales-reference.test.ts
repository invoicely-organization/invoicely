// INV-119 "API: справочните данни за продажбите": the rows of document_kinds and vat_treatments, without a database.
// К1 (the rows of packages/db/reference/ are the tables of the task and of INV-115, and the seed migration carries the
// same rows) and the owners of К10. The migrated database (К1, К2, К10) and the route (К3 to К9) are in
// e2e/scenarios/inv119-spravochni-prodazhbi.spec.ts.
//
// К1 says "същите кодове, ставки и основания като в packages/shared". packages/shared holds the kinds of documents
// (DOCUMENT_KINDS) and the schema of a treatment, but no list of the treatments: the list of INV-115 is its table,
// written here from the task. The kinds are compared with DOCUMENT_KINDS.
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

const byCode = (rows: readonly Row[]): Map<string, Row> => new Map(rows.map((r) => [String(r['code']), r]));

// INV-119 "Какво правим" т. 1: code, title, direction ("и двете", "изходящ", "входящ"), nap_doc_type_code.
const KINDS = [
  ['invoice', 'Фактура', 'both', '01'],
  ['debit_note', 'Дебитно известие', 'both', '02'],
  ['credit_note', 'Кредитно известие', 'both', '03'],
  ['protocol_117', 'Протокол по чл. 117', 'outgoing', '09'],
  ['sales_report', 'Отчет за продажбите', 'outgoing', '81'],
  ['customs_declaration', 'Митническа декларация', 'incoming', '07'],
  ['other', 'Друг документ', 'incoming', '09'],
] as const;

// INV-115, the table of the treatments (code, title, vatRateBp, legalBasis, "Иска ДДС номер" with the kind for VIES),
// and INV-119 "Какво правим" т. 2 (the cell of the base and the cell of the tax).
const TREATMENTS = [
  ['sale_standard_20', '20%', 2000, null, false, null, { base: 11, vat: 21 }],
  ['sale_reduced_9', '9%', 900, null, false, null, { base: 13, vat: 24 }],
  ['sale_icd_goods', '0%: вътреобщностна доставка на стоки', 0, 'чл. 53, ал. 1 във връзка с чл. 7 ЗДДС', true, 'goods', { base: 15 }],
  ['sale_export_goods', '0%: износ на стоки извън ЕС', 0, 'чл. 28 ЗДДС', false, null, { base: 14 }],
  ['sale_eu_services', 'Без ДДС: услуга за фирма от ЕС', null, 'чл. 21, ал. 2 ЗДДС, обратно начисляване', true, 'services', { base: 17 }],
  ['sale_non_eu_services', 'Без ДДС: услуга за клиент извън ЕС', null, 'чл. 21, ал. 2 ЗДДС', false, null, { base: 18 }],
  ['sale_exempt_housing_rent', 'Освободена: наем на жилище на физическо лице', null, 'чл. 45, ал. 4 ЗДДС', false, null, { base: 19 }],
  ['sale_exempt_land_buildings', 'Освободена: земя и стари сгради', null, 'чл. 45, ал. 1 и 3 ЗДДС', false, null, { base: 19 }],
  ['sale_not_registered', 'Без ДДС: фирмата не е регистрирана по ДДС', null, 'чл. 113, ал. 9 ЗДДС', false, null, {}],
  ['self_supply_goods', '20%: стока за лични нужди', 2000, 'чл. 6, ал. 3 ЗДДС', false, null, { base: 11, vat: 23 }],
  ['self_supply_services', '20%: услуга за лични нужди', 2000, 'чл. 9, ал. 3 ЗДДС', false, null, { base: 11, vat: 23 }],
] as const;

// Agent notes: the rows of the table of Konstantin carry his name, the three by the law wait for INV-72.
const BY_THE_LAW = ['sale_reduced_9', 'sale_not_registered', 'self_supply_services'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('К1: document_kinds has the seven rows of the task', () => {
  const rows = referenceRows('document_kinds');

  test('К1: the seven kinds with their title, direction and code by ППЗДДС', () => {
    expect(rows.map((r) => [r['code'], r['title'], r['direction'], r['nap_doc_type_code']])).toEqual(KINDS.map((k) => [...k]));
  });

  test('К1: every kind is a kind of DOCUMENT_KINDS of packages/shared; only `receipt` (INV-104, M3) has no row yet', () => {
    const codes = rows.map((r) => String(r['code']));
    expect(DOCUMENT_KINDS.filter((k) => !codes.includes(k))).toEqual(['receipt']);
    expect(codes.filter((c) => !(DOCUMENT_KINDS as readonly string[]).includes(c))).toEqual([]);
  });
});

describe('К1: vat_treatments has the eleven rows of INV-115 with the cells of the task', () => {
  const rows = referenceRows('vat_treatments');

  test('К1: the eleven treatments with the code, title, rate, ground, VAT number and VIES of INV-115 and the cells of INV-119', () => {
    expect(
      rows.map((r) => [r['code'], r['title'], r['rate_bp'], r['legal_basis'], r['requires_vat_number'], r['vies_kind'], r['cells']]),
    ).toEqual(TREATMENTS.map((t) => [...t]));
  });

  test('К1: for a sale the credit is none, no protocol under чл. 117 is asked and the code for SAF-T is empty', () => {
    for (const r of rows) {
      expect([r['credit'], r['requires_protocol_117'], r['saft_tax_code']], String(r['code'])).toEqual(['none', false, null]);
    }
  });

  test('К1: the rows of Konstantin carry his table as approved_by, the three by the law say they wait for INV-72', () => {
    for (const r of rows) {
      const approved = String(r['approved_by']);
      if (BY_THE_LAW.includes(String(r['code']))) expect(approved, String(r['code'])).toMatch(/^по закона \(ЗДДС .*\), чака потвърждение в INV-72$/);
      else expect(approved, String(r['code'])).toBe('Константин, Правила за категориите');
    }
  });
});

describe('К1: the common columns of the two tables (ADR-006 §2)', () => {
  for (const table of ['document_kinds', 'vat_treatments']) {
    test(`К1: every row of ${table} is version 1 from 01.01.2026 without an end, with a fixed id and a source`, () => {
      const rows = referenceRows(table);
      for (const r of rows) {
        expect([r['version'], r['valid_from'], r['valid_to'], r['supersedes_id'], r['superseded_by_id']], String(r['code'])).toEqual([1, '2026-01-01', null, null, null]);
        expect(String(r['id'])).toMatch(UUID);
        expect(String(r['source']).trim()).not.toBe('');
      }
      expect(new Set(rows.map((r) => r['id'])).size).toBe(rows.length);
      expect(new Set(rows.map((r) => r['code'])).size).toBe(rows.length);
    });

    test(`К1: the seed migration of ${table} writes the rows of reference/${table}.json`, () => {
      const seeded = byCode(seededRows(table));
      const file = byCode(referenceRows(table));
      expect([...seeded.keys()].sort()).toEqual([...file.keys()].sort());
      for (const [code, row] of file) expect(seeded.get(code), code).toEqual(row);
    });
  }
});

describe('К10: the owners of the two tables', () => {
  const ownersOf = (table: string): string[] =>
    Object.entries(owners as Readonly<Record<string, readonly string[]>>).filter(([, tables]) => tables.includes(table)).map(([owner]) => owner);

  test('К10: owners.ts has document_kinds at documents and vat_treatments at chart', () => {
    expect(ownersOf('document_kinds')).toEqual(['documents']);
    expect(ownersOf('vat_treatments')).toEqual(['chart']);
  });
});
