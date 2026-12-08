// INV-119 "API: справочните данни за продажбите (видове документи и ДДС третирания)": one test per criterion against
// the local stack (the api of the PR, Supabase Auth, the database its migrations made from empty). No browser: the
// form of the invoice is INV-219. Every answer passes the schema of the route of packages/shared (`expectContract`).
// The contract these tests assume is at the top of e2e/support/vat-treatments.ts. The rows without a database (К1) and
// the rule of the kinds of documents (К3 to К6) are also in packages/db/sales-reference.test.ts and
// packages/domain/src/vat/sales-treatments.test.ts.
import { spawnSync } from 'node:child_process';
import { expect, test } from '../support/test';
import { dbUrl, isLocal, repoRoot } from '../support/env';
import { inTx, query, type PgClient } from '../support/db';
import { accessToken } from '../support/registration';
import { createCompany, FIRMA_A, FIRMA_B, FIRMA_V } from '../support/companies';
import { errorOf, expectContract, inCompanyTx } from '../support/counterparties';
import {
  CELLS, codesOf, DOCUMENT_KIND_ROWS, documentKindRows, FOR_INVOICE, getVatTreatments, TREATMENTS, treatmentsOf, vatTreatmentRows,
} from '../support/vat-treatments';
import * as chartQueries from '../../apps/api/src/modules/chart/chart.queries.ts';
import * as documentsQueries from '../../apps/api/src/modules/documents/documents.queries.ts';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };

type KantoraFixture = (o: typeof MARIA) => Promise<{ email: string; password: string; workspaceId: string; userId: string }>;

const TABLES = ['document_kinds', 'vat_treatments'] as const;
const INVOICE_ON_1_DEC = { documentKind: 'invoice', date: '2026-12-01' }; // К3: "documentKind=invoice&date=2026-12-01"

// Мария with Фирма А ЕООД (VAT registration from 01.03.2024) and Фирма Б ООД (without VAT registration).
async function maria(kantora: KantoraFixture) {
  const k = await kantora(MARIA);
  const token = await accessToken(k.email, k.password);
  const firmaA = await createCompany(token, k.workspaceId, FIRMA_A);
  const firmaB = await createCompany(token, k.workspaceId, FIRMA_B);
  return { ...k, token, firmaA, firmaB };
}

// What a statement of the role app_api on a reference table ends with: the SQLSTATE of the refusal, or null when the
// database let it through. In a savepoint, so the transaction of the test goes on, and rolled back either way.
async function refusalOf(c: PgClient, statement: string): Promise<string | null> {
  await c.query('savepoint attempt');
  try {
    await c.query(statement);
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? 'unknown';
  } finally {
    await c.query('rollback to savepoint attempt');
  }
}

function runCheck(script: string) {
  return spawnSync('pnpm', ['--filter', '@invoicely/db', 'run', script], {
    cwd: repoRoot(),
    env: { ...process.env, MIGRATIONS_DATABASE_URL: dbUrl() },
    encoding: 'utf8',
    timeout: 120_000,
  });
}

test('К1: after the migrations document_kinds has the seven rows of the task and vat_treatments the eleven, with the codes, rates, grounds and cells of the tables', async () => {
  const kinds = await documentKindRows();
  expect(kinds.map(({ code, title, direction, napDocTypeCode }) => ({ code, title, direction, napDocTypeCode }))).toEqual(
    [...DOCUMENT_KIND_ROWS].sort((a, b) => a.code.localeCompare(b.code)),
  ); // К1: "седемте реда от таблицата"

  const treatments = await vatTreatmentRows();
  expect(treatments.map((t) => t.code)).toEqual(Object.keys(TREATMENTS).sort()); // К1: "единадесетте"
  for (const t of treatments) {
    const expected = TREATMENTS[t.code];
    expect({ title: t.title, rateBp: t.rateBp, legalBasis: t.legalBasis, requiresVatNumber: t.requiresVatNumber, viesKind: t.viesKind }, t.code).toEqual({
      title: expected?.title, rateBp: expected?.vatRateBp, legalBasis: expected?.legalBasis, requiresVatNumber: expected?.requiresVatNumber, viesKind: expected?.viesKind,
    }); // К1: "същите кодове, ставки и основания"
    expect(t.cells, t.code).toEqual(CELLS[t.code]); // "Какво правим" т. 2: the cells
    expect([t.credit, t.requiresProtocol117, t.saftTaxCode], t.code).toEqual(['none', false, null]); // Agent notes
  }
  // "Всички редове са с valid_from 01.01.2026 и без valid_to."
  for (const row of [...kinds, ...treatments]) expect([row.version, row.validFrom, row.validTo], row.code).toEqual([1, '2026-01-01', null]);
});

test('К2: the role app_api may only read the two tables: an UPDATE or a DELETE of a row is refused', async () => {
  for (const table of TABLES) {
    const privileges = await query<{ privilege: string; granted: boolean }>(
      `select p as privilege, has_table_privilege('app_api', 'app.${table}', p) as granted
         from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) as p`,
    );
    expect(privileges.filter((p) => p.granted).map((p) => p.privilege), table).toEqual(['SELECT']); // К2: "ролята има само SELECT"

    const refused = await inTx(async (c) => {
      await c.query('set local role app_api');
      const seen = await c.query<{ n: number }>(`select count(*)::int as n from app.${table}`);
      return {
        rows: seen.rows[0]?.n ?? 0,
        update: await refusalOf(c, `update app.${table} set title = 'друго'`),
        remove: await refusalOf(c, `delete from app.${table}`),
      };
    });
    expect(refused.rows, table).toBeGreaterThan(0); // the role reads the rows, so the refusal is not an empty table
    expect([refused.update, refused.remove], table).toEqual(['42501', '42501']); // К2: insufficient_privilege
  }
  expect((await vatTreatmentRows()).map((t) => t.title)).not.toContain('друго');
});

test('К3: Фирма А, registered for VAT from 01.03.2024, gets for an invoice on 01.12.2026 the eight treatments of an invoice, without sale_not_registered', async ({ kantora }) => {
  const m = await maria(kantora);
  const r = await getVatTreatments(m.token, m.firmaA, INVOICE_ON_1_DEC);
  expect(r.status).toBe(200);
  expectContract('listVatTreatments', r); // К3: "минава през схемата от packages/shared"
  expect(codesOf(r)).toEqual([...FOR_INVOICE]); // К3: "осем третирания"
  expect(codesOf(r)).not.toContain('sale_not_registered');
  for (const t of treatmentsOf(r)) {
    const { id, code, ...rest } = t;
    expect(rest, code).toEqual(TREATMENTS[code]);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  }
  expect((r.body as { nextCursor: unknown }).nextCursor).toBeNull();

  // A debit note and a credit note carry what an invoice carries (INV-115: "фактура, известие").
  for (const documentKind of ['debit_note', 'credit_note']) {
    expect(codesOf(await getVatTreatments(m.token, m.firmaA, { documentKind, date: '2026-12-01' })), documentKind).toEqual([...FOR_INVOICE]);
  }
});

test('К4: Фирма Б, without VAT registration, gets only sale_not_registered with the ground „чл. 113, ал. 9 ЗДДС“', async ({ kantora }) => {
  const m = await maria(kantora);
  const r = await getVatTreatments(m.token, m.firmaB, INVOICE_ON_1_DEC);
  expect(r.status).toBe(200);
  expectContract('listVatTreatments', r);
  expect(codesOf(r)).toEqual(['sale_not_registered']); // К4
  expect(treatmentsOf(r)[0]).toMatchObject({ legalBasis: 'чл. 113, ал. 9 ЗДДС', vatRateBp: null }); // К4
});

test('К5: a company registered for VAT from 01.12.2026 gets only sale_not_registered for 30.11.2026 and the eight for 01.12.2026', async ({ kantora }) => {
  const k = await kantora(MARIA);
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, { ...FIRMA_V, vatRegisteredFrom: '2026-12-01' });

  const before = await getVatTreatments(token, companyId, { documentKind: 'invoice', date: '2026-11-30' });
  expect(before.status).toBe(200);
  expect(codesOf(before)).toEqual(['sale_not_registered']); // К5

  const after = await getVatTreatments(token, companyId, { documentKind: 'invoice', date: '2026-12-01' });
  expect(after.status).toBe(200);
  expect(codesOf(after)).toEqual([...FOR_INVOICE]); // К5: "получава осемте"
});

test('К6: protocol_117 gives Фирма А the two self supplies and Фирма Б nothing; sales_report gives Фирма А sale_standard_20, sale_reduced_9 and sale_exempt_housing_rent', async ({ kantora }) => {
  const m = await maria(kantora);
  const protocolA = await getVatTreatments(m.token, m.firmaA, { documentKind: 'protocol_117', date: '2026-12-01' });
  expectContract('listVatTreatments', protocolA);
  expect(codesOf(protocolA)).toEqual(['self_supply_goods', 'self_supply_services']); // К6

  const protocolB = await getVatTreatments(m.token, m.firmaB, { documentKind: 'protocol_117', date: '2026-12-01' });
  expect(protocolB.status).toBe(200);
  expectContract('listVatTreatments', protocolB);
  expect(treatmentsOf(protocolB)).toEqual([]); // К6: "а Фирма Б празен списък"

  const reportA = await getVatTreatments(m.token, m.firmaA, { documentKind: 'sales_report', date: '2026-12-01' });
  expectContract('listVatTreatments', reportA);
  expect(codesOf(reportA)).toEqual(['sale_standard_20', 'sale_reduced_9', 'sale_exempt_housing_rent']); // К6

  // "Какво правим" т. 3: without VAT registration "за протокол и отчет празен списък".
  expect(treatmentsOf(await getVatTreatments(m.token, m.firmaB, { documentKind: 'sales_report', date: '2026-12-01' }))).toEqual([]);
});

test('К7: without documentKind, or with a date that is not a date, the answer is 400 VALIDATION_FAILED with the field', async ({ kantora }) => {
  const m = await maria(kantora);
  const wrong: [Record<string, string>, string][] = [
    [{ date: '2026-12-01' }, 'documentKind'], // К7: "documentKind липсва"
    [{ documentKind: 'invoice', date: '01.12.2026' }, 'date'], // К7: "date не е дата"
    [{ documentKind: 'invoice', date: '2026-02-30' }, 'date'],
    [{ documentKind: 'invoice' }, 'date'],
    [{ documentKind: 'contract', date: '2026-12-01' }, 'documentKind'], // not a kind of DOCUMENT_KINDS
  ];
  for (const [params, field] of wrong) {
    const r = await getVatTreatments(m.token, m.firmaA, params);
    expect(r.status, JSON.stringify(params)).toBe(400);
    expectContract('listVatTreatments', r);
    expect(errorOf(r).code, JSON.stringify(params)).toBe('VALIDATION_FAILED'); // К7
    const fields = (errorOf(r).details?.['fields'] ?? []) as { path: string }[];
    expect(fields.map((f) => f.path), JSON.stringify(params)).toEqual([field]); // К7: "с полето"
  }
});

test('К8: a user of another workspace gets 403 for the treatments of Фирма А', async ({ kantora }) => {
  const m = await maria(kantora);
  const ivan = await kantora(IVAN);
  const ivanToken = await accessToken(ivan.email, ivan.password);
  await createCompany(ivanToken, ivan.workspaceId, FIRMA_V);

  const foreign = await getVatTreatments(ivanToken, m.firmaA, INVOICE_ON_1_DEC);
  expect(foreign.status).toBe(403); // К8
  expectContract('listVatTreatments', foreign);
  expect(errorOf(foreign).code).toBe('FORBIDDEN');
  expect(treatmentsOf(foreign)).toEqual([]);

  // Without a login nobody reads them either.
  expect((await getVatTreatments('', m.firmaA, INVOICE_ON_1_DEC)).status).toBe(401);
});

test('К9: sale_eu_services comes with vatRateBp null, requiresVatNumber true and viesKind "services"; sale_icd_goods with vatRateBp 0 and viesKind "goods"', async ({ kantora }) => {
  const m = await maria(kantora);
  const r = await getVatTreatments(m.token, m.firmaA, INVOICE_ON_1_DEC);
  expectContract('listVatTreatments', r);
  const byCode = new Map(treatmentsOf(r).map((t) => [t.code, t]));
  expect(byCode.get('sale_eu_services')).toMatchObject({ vatRateBp: null, requiresVatNumber: true, viesKind: 'services' }); // К9
  expect(byCode.get('sale_icd_goods')).toMatchObject({ vatRateBp: 0, requiresVatNumber: true, viesKind: 'goods' }); // К9
});

test('К10: the checks of the reference data pass with the two new tables: the database equals the files, a row does not change and two versions of a code do not overlap', async () => {
  // Both tables are in the database, so check:reference compares them and does not skip them.
  const present = await query<{ name: string }>(
    `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'app' and c.relkind = 'r' and c.relname = any($1::text[]) order by 1`,
    [[...TABLES]],
  );
  expect(present.map((p) => p.name)).toEqual([...TABLES]);

  const reference = runCheck('check:reference');
  expect(reference.status, `${reference.stdout}\n${reference.stderr}`).toBe(0); // К10: "базата е равна на файловете"
  const migrations = runCheck('check:reference-migrations');
  expect(migrations.status, `${migrations.stdout}\n${migrations.stderr}`).toBe(0);

  for (const table of TABLES) {
    // К10: "редът не се променя": the trigger refuses a new value and a delete for every role, the superuser too.
    const changed = await inTx(async (c) => ({
      update: await refusalOf(c, `update app.${table} set title = 'друго'`),
      remove: await refusalOf(c, `delete from app.${table}`),
    }));
    expect([changed.update, changed.remove], table).toEqual(['23000', '23000']); // integrity_constraint_violation of the guard

    // К10: "версиите не се застъпват": a second version of a code in force on the same days is refused.
    const overlap = await inTx(async (c) => {
      await c.query('set constraints all immediate');
      const columns = await c.query<{ list: string }>(
        `select string_agg(quote_ident(column_name), ', ' order by ordinal_position) as list from information_schema.columns
          where table_schema = 'app' and table_name = $1 and column_name not in ('id', 'version', 'created_at')`,
        [table],
      );
      const list = columns.rows[0]?.list ?? '';
      return refusalOf(c, `insert into app.${table} (id, version, ${list}) select app.uuid_v7(), 2, ${list} from app.${table} limit 1`);
    });
    expect(overlap, table).toBe('23P01'); // exclusion_violation of <table>_no_overlap
  }
});

test('Какво правим т. 4: chartQueries.getVatTreatment and listSalesTreatments, and documentsQueries.getDocumentKind, give the version in force to another module', async ({ kantora }) => {
  const m = await maria(kantora);
  const answered = treatmentsOf(await getVatTreatments(m.token, m.firmaA, INVOICE_ON_1_DEC));
  const standard = answered.find((t) => t.code === 'sale_standard_20');

  const result = await inCompanyTx(m.userId, m.firmaA, async (tx) => ({
    one: await chartQueries.getVatTreatment(tx, standard?.id ?? ''),
    none: await chartQueries.getVatTreatment(tx, '019b0000-0000-7000-8000-0000000fa119'),
    registered: await chartQueries.listSalesTreatments(tx, { documentKind: 'invoice', date: '2026-12-01', vatRegistered: true }),
    notRegistered: await chartQueries.listSalesTreatments(tx, { documentKind: 'invoice', date: '2026-12-01', vatRegistered: false }),
    beforeTheRows: await chartQueries.listSalesTreatments(tx, { documentKind: 'invoice', date: '2025-12-31', vatRegistered: true }),
    invoice: await documentsQueries.getDocumentKind(tx, 'invoice', '2026-12-01'),
    report: await documentsQueries.getDocumentKind(tx, 'sales_report', '2026-12-01'),
    beforeTheKinds: await documentsQueries.getDocumentKind(tx, 'invoice', '2025-12-31'),
    unknown: await documentsQueries.getDocumentKind(tx, 'receipt', '2026-12-01'),
  }));

  expect(result.one).toMatchObject({
    id: standard?.id, code: 'sale_standard_20', title: '20%', rateBp: 2000, legalBasis: null, credit: 'none', cells: { base: 11, vat: 21 },
    requiresProtocol117: false, requiresVatNumber: false, viesKind: null,
  });
  expect(result.none).toBeNull();
  expect(result.registered.map((t) => t.code)).toEqual([...FOR_INVOICE]);
  expect(result.registered.map((t) => t.id)).toEqual(answered.map((t) => t.id)); // the ids the route answers
  expect(result.notRegistered.map((t) => t.code)).toEqual(['sale_not_registered']);
  expect(result.beforeTheRows).toEqual([]); // no version is in force before 01.01.2026 (ADR-006 §3: the version by the date)
  expect(result.invoice).toMatchObject({ code: 'invoice', title: 'Фактура', direction: 'both', napDocTypeCode: '01' });
  expect(result.report).toMatchObject({ code: 'sales_report', direction: 'outgoing', napDocTypeCode: '81' });
  expect(result.beforeTheKinds).toBeNull();
  expect(result.unknown).toBeNull(); // `receipt` has no row yet
});
