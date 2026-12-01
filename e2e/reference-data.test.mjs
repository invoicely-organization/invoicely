// INV-81: the reference tables deadline_rules and holidays on a real Postgres, migrated by the api at start (as on
// staging: "seed миграцията е минала при старта на api"). This file: К1–К7, К9 and the holiday of К12. К8 is in
// reference-migrations-check.test.mjs; К1 (owners.ts) also in packages/db/periods-owners.test.ts; К10–К15 in
// packages/domain/src/calendar/calendar.test.ts. Postgres runs in Docker, as in closed-database.test.mjs (INV-76).
//
// Contract assumed (the task gives the behaviour, not these names; the test author decided them, see the PR):
// - Migrations run when the api starts (INV-76 К11): the test builds apps/api and runs `node <build>/main.js`.
// - The reference files are packages/db/reference/deadline_rules.json and packages/db/reference/holidays.json: a JSON
//   array of rows, keys = column names, values as Postgres to_jsonb gives them (dates 'YYYY-MM-DD', empty = null).
// - `pnpm --filter @invoicely/db run check:reference [dir]` with MIGRATIONS_DATABASE_URL compares the reference tables
//   with the files in `dir` (default packages/db/reference): exit code 0 when green; non-zero when red, and the output
//   names the table.
// - The rule codes: vat_return (ДДС), nra_forms_1_6 (обр. 1 и обр. 6), pit_tax (данъкът по ЗДДФЛ), nssi_appendix_9
//   (Приложение 9), cit_quarterly_advance (авансови вноски по ЗКПО), cit_annual_return (ГДД),
//   annual_financial_statements (ГФО). A holiday's `code` is its date (task, Agent notes).
// - "In force on a day": valid_from <= day, valid_to empty or >= day, superseded_by_id empty (ADR-006 §2).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = join(root, 'apps/api');
const referenceDir = join(root, 'packages/db/reference');
const PG_IMAGE = 'postgres:17-alpine';

// Made-up fixed ids for the probe rows the tests insert and roll back (UUID v7 shape, ADR-003 §1).
const PROBE_A = '019b0000-0000-7000-8000-0000000fa001';

// ADR-006 §2: the common columns of every reference table; ADR-003 §4 and the task: their own columns.
const COMMON = ['id', 'code', 'version', 'valid_from', 'valid_to', 'supersedes_id', 'superseded_by_id', 'source', 'approved_by'];
const OWN = { deadline_rules: ['title', 'formula', 'applies_to'], holidays: ['date', 'title'] };

// ---------------------------------------------------------------------------------------------------------------
// Postgres in Docker, reached by the tests through `docker exec psql` and by the api through a port.

function docker(args, timeout = 300_000) {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout }).trim();
}

async function startPostgres() {
  const name = `invoicely-inv81-${randomUUID().slice(0, 8)}`;
  docker(['run', '-d', '--rm', '--name', name, '-e', `POSTGRES_PASSWORD=${randomBytes(12).toString('hex')}`, '-p', '127.0.0.1::5432', PG_IMAGE], 600_000);
  const mapped = docker(['port', name, '5432/tcp']).split('\n')[0];
  const port = Number(mapped.slice(mapped.lastIndexOf(':') + 1));
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const r = spawnSync('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], { encoding: 'utf8' });
    if (r.status === 0) return { name, port };
    await sleep(500);
  }
  throw new Error(`Postgres in ${name} did not become ready`);
}

// Runs a psql script as `user` over the local socket, stopping at the first error; VERBOSITY=verbose puts the SQLSTATE
// and the CONTEXT (the PL/pgSQL function that raised) into stderr.
function psql(container, script, user = 'postgres') {
  const r = spawnSync(
    'docker',
    ['exec', '-i', container, 'psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-U', user, '-d', 'postgres'],
    { input: script, encoding: 'utf8', timeout: 60_000 },
  );
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

function psqlOk(container, script, user = 'postgres') {
  const r = psql(container, script, user);
  assert.equal(r.status, 0, `psql as ${user} failed:\n${r.stderr}\nscript:\n${script}`);
  return r.stdout.trim();
}

// The rows of `query` as JSON, as superuser (the test's view of what is really in the database).
function rows(container, query) {
  return JSON.parse(psqlOk(container, `select coalesce(json_agg(t), '[]'::json) from (${query}) t;`));
}

function createRoles(container, ownerPw, apiPw) {
  psqlOk(
    container,
    [
      'create role anon nologin noinherit;',
      'create role authenticated nologin noinherit;',
      `create role app_owner login createrole bypassrls password '${ownerPw}';`,
      'grant create on database postgres to app_owner;',
      `create role app_api login nobypassrls password '${apiPw}';`,
    ].join('\n'),
  );
}

function dbUrl(user, password, port) {
  const u = new URL('postgresql://127.0.0.1/postgres');
  u.port = String(port);
  u.username = user;
  u.password = password;
  return u.href;
}

async function freePort() {
  return new Promise((res, rej) => {
    const srv = createNetServer();
    srv.once('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => res(port));
    });
  });
}

function buildApi() {
  const buildDir = mkdtempSync(join(apiDir, '.e2e-inv81-'));
  execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json', '--outDir', buildDir], {
    cwd: apiDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 300_000,
  });
  assert.ok(existsSync(join(buildDir, 'main.js')), 'the api build has no main.js');
  return buildDir;
}

function cleanEnv(extra) {
  const env = { ...process.env, NO_COLOR: '1' };
  for (const k of ['DATABASE_URL', 'MIGRATIONS_DATABASE_URL', 'PORT', 'SUPABASE_URL']) delete env[k];
  return { ...env, ...extra };
}

function startApi(buildDir, env) {
  const child = spawn('node', [join(buildDir, 'main.js')], { cwd: apiDir, detached: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const proc = { child, out: '', exited: false };
  child.stdout.on('data', (d) => (proc.out += d));
  child.stderr.on('data', (d) => (proc.out += d));
  child.on('exit', () => (proc.exited = true));
  return proc;
}

async function waitHealth(proc, url, ms = 180_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline && !proc.exited) {
    try {
      const r = await fetch(`${url}/health`);
      if (r.status === 200) return true;
    } catch {
      // not listening yet
    }
    await sleep(300);
  }
  return false;
}

async function stopApi(proc) {
  if (!proc || proc.exited) return;
  try {
    process.kill(-proc.child.pid, 'SIGTERM');
  } catch {
    return;
  }
  const deadline = Date.now() + 30_000;
  while (!proc.exited && Date.now() < deadline) await sleep(100);
}

// ---------------------------------------------------------------------------------------------------------------
// What the trigger, EXCLUDE and the grants answer, told apart by SQLSTATE and CONTEXT.

const PERMISSION_DENIED = /\b42501\b/; // insufficient_privilege
const EXCLUSION_VIOLATION = /\b23P01\b/; // exclusion_violation
// A refusal raised inside a trigger function: CONTEXT names the PL/pgSQL function; not a grant or a constraint.
function assertTriggerRefused(r, what) {
  assert.notEqual(r.status, 0, `${what} passed; the trigger should refuse it`);
  assert.match(r.stderr, /PL\/pgSQL function/, `${what} was refused, but not by a trigger function:\n${r.stderr}`);
  assert.doesNotMatch(r.stderr, PERMISSION_DENIED, `${what} was refused by the grants, not by the trigger:\n${r.stderr}`);
}

// A transaction as app_owner (the role of the migrations) that is always rolled back; deferred constraints are checked
// before the end, so what would fail at COMMIT fails here.
function ownerTx(container, statements) {
  return psql(container, ['begin;', statements, 'set constraints all immediate;', 'rollback;'].join('\n'), 'app_owner');
}

// A row copied from `id` with `changes` (a jsonb object literal in SQL), as an INSERT into the same table. Copying
// keeps every column the implementer added (created_at, created_by, ...) valid.
function copyRow(table, id, changes) {
  return `insert into app.${table} select (jsonb_populate_record(null::app.${table}, to_jsonb(r) || ${changes})).* from app.${table} r where r.id = '${id}';`;
}

function readReference(table) {
  return JSON.parse(readFileSync(join(referenceDir, `${table}.json`), 'utf8'));
}

// ---------------------------------------------------------------------------------------------------------------

describe('INV-81: the reference tables deadline_rules and holidays on a real Postgres', () => {
  const ownerPw = randomBytes(12).toString('hex');
  const apiPw = randomBytes(12).toString('hex');
  let pg;
  let buildDir;
  let env;
  let api;
  const tmpDirs = [];

  before(async () => {
    pg = await startPostgres();
    createRoles(pg.name, ownerPw, apiPw);
    buildDir = buildApi();
    const port = await freePort();
    env = cleanEnv({
      PORT: String(port),
      MIGRATIONS_DATABASE_URL: dbUrl('app_owner', ownerPw, pg.port),
      DATABASE_URL: dbUrl('app_api', apiPw, pg.port),
    });
    // К1, К9: "Когато (всички) миграции минат върху празна база"
    api = startApi(buildDir, env);
    const up = await waitHealth(api, `http://127.0.0.1:${port}`);
    assert.ok(up, `the api did not start and migrate the empty database; it printed:\n${api.out.slice(-4000)}`);
  }, { timeout: 900_000 });

  after(async () => {
    await stopApi(api);
    if (pg) spawnSync('docker', ['rm', '-f', pg.name], { stdio: 'ignore' });
    if (buildDir) rmSync(buildDir, { recursive: true, force: true });
    for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
  });

  // The id of the version of `code` in force on 2026-12-01 (today); the test asserts in К2 that there is exactly one.
  function ruleId(code) {
    const found = rows(pg.name, `select id from app.deadline_rules where code = '${code}' and superseded_by_id is null and valid_from <= date '2026-12-01' and (valid_to is null or valid_to >= date '2026-12-01')`);
    assert.equal(found.length, 1, `deadline_rules has ${found.length} rules in force for ${code}`);
    return found[0].id;
  }

  function holidayId(date) {
    const found = rows(pg.name, `select id from app.holidays where date = date '${date}' and superseded_by_id is null`);
    assert.equal(found.length, 1, `holidays has ${found.length} rows in force for ${date}`);
    return found[0].id;
  }

  // ----- К1 -------------------------------------------------------------------------------------------------

  for (const table of ['deadline_rules', 'holidays']) {
    test(`К1: app.${table} has the common columns of ADR-006 and its own columns`, () => {
      const cols = rows(pg.name, `select column_name from information_schema.columns where table_schema = 'app' and table_name = '${table}'`).map((r) => r.column_name);
      assert.ok(cols.length > 0, `app.${table} does not exist`); // К1
      for (const c of [...COMMON, ...OWN[table]]) assert.ok(cols.includes(c), `app.${table} has no column ${c}`); // К1; ADR-006 §2; ADR-003 §4
    });

    test(`К1: every row of app.${table} has a non-empty source`, () => {
      const [{ total, empty }] = rows(pg.name, `select count(*)::int as total, count(*) filter (where source is null or btrim(source) = '')::int as empty from app.${table}`);
      assert.ok(total > 0, `app.${table} is empty after the seed migration`); // К1, К2, К3
      assert.equal(empty, 0, `${empty} rows of app.${table} have an empty source`); // К1: "всеки ред има непразен source"
    });
  }

  // ----- К2 -------------------------------------------------------------------------------------------------

  test('К2: deadline_rules has exactly one rule in force for each of the eight obligations', () => {
    // К2: ДДС, обр. 1 и обр. 6, данъка по ЗДДФЛ, Приложение 9, авансовите вноски по ЗКПО, ГДД и ГФО.
    const codes = ['vat_return', 'nra_forms_1_6', 'pit_tax', 'nssi_appendix_9', 'cit_quarterly_advance', 'cit_annual_return', 'annual_financial_statements'];
    const inForce = rows(pg.name, "select code, count(*)::int as n from app.deadline_rules where superseded_by_id is null and valid_from <= date '2026-12-01' and (valid_to is null or valid_to >= date '2026-12-01') group by code");
    const byCode = Object.fromEntries(inForce.map((r) => [r.code, r.n]));
    for (const code of codes) assert.equal(byCode[code] ?? 0, 1, `deadline_rules has ${byCode[code] ?? 0} rules in force for ${code}`); // К2: "по едно действащо правило"
  });

  // ----- К3 and the holiday of К12 ---------------------------------------------------------------------------

  test('К3: holidays has the non-working days of 2026 and 2027, with Orthodox Easter and 24–26 December', () => {
    const dates = new Set(rows(pg.name, 'select date::text as d from app.holidays where superseded_by_id is null').map((r) => r.d));
    const expected = [
      '2026-04-10', '2026-04-11', '2026-04-12', '2026-04-13', // К3: Великден 10.04 до 13.04.2026
      '2027-04-30', '2027-05-01', '2027-05-02', '2027-05-03', // К3: Великден 30.04 до 03.05.2027
      '2026-12-24', '2026-12-25', '2026-12-26', // К3: 24.12, 25.12 и 26.12 на 2026
      '2027-12-24', '2027-12-25', '2027-12-26', // К3: 24.12, 25.12 и 26.12 на 2027
      // К3 "неработните дни за 2026 и 2027": the fixed official holidays of КТ чл. 154, ал. 1
      '2026-01-01', '2026-03-03', '2026-05-01', '2026-05-06', '2026-05-24', '2026-09-06', '2026-09-22',
      '2027-01-01', '2027-03-03', '2027-05-06', '2027-05-24', '2027-09-06', '2027-09-22',
    ];
    const missing = expected.filter((d) => !dates.has(d));
    assert.deepEqual(missing, [], `holidays misses ${missing.join(', ')}`);
  });

  test('К12: holidays has 28.12.2026, a rest day by КТ чл. 154, ал. 2 because 26.12.2026 is a Saturday', () => {
    const found = rows(pg.name, "select date::text as d from app.holidays where date = date '2026-12-28' and superseded_by_id is null");
    assert.deepEqual(found, [{ d: '2026-12-28' }]); // К12; КТ чл. 154, ал. 2
  });

  // ----- К4 -------------------------------------------------------------------------------------------------

  test('К4: the trigger refuses an UPDATE of title in holidays, also from app_owner (the role of migrations)', () => {
    const id = holidayId('2026-12-25');
    const r = ownerTx(pg.name, `update app.holidays set title = 'Рождество Христово (поправено)' where id = '${id}';`);
    assertTriggerRefused(r, 'UPDATE app.holidays SET title as app_owner'); // К4
  });

  test('К4: the trigger refuses an UPDATE of formula in deadline_rules, also from app_owner', () => {
    const id = ruleId('vat_return');
    const r = ownerTx(pg.name, `update app.deadline_rules set formula = formula, title = title || ' ' where id = '${id}';`);
    assertTriggerRefused(r, 'UPDATE app.deadline_rules SET title as app_owner'); // К4: "UPDATE смени друга колона"
  });

  test('К4: the trigger refuses a DELETE in holidays and in deadline_rules, also from app_owner', () => {
    const r1 = ownerTx(pg.name, `delete from app.holidays where id = '${holidayId('2026-12-24')}';`);
    assertTriggerRefused(r1, 'DELETE FROM app.holidays as app_owner'); // К4: "или DELETE изтрие ред"
    const r2 = ownerTx(pg.name, `delete from app.deadline_rules where id = '${ruleId('nssi_appendix_9')}';`);
    assertTriggerRefused(r2, 'DELETE FROM app.deadline_rules as app_owner'); // К4
  });

  // ----- К5 -------------------------------------------------------------------------------------------------

  test('К5: valid_to may go once from empty to a date; a second change of it is refused', () => {
    const id = ruleId('vat_return');
    const once = ownerTx(pg.name, `update app.deadline_rules set valid_to = '2026-12-31' where id = '${id}';`);
    assert.equal(once.status, 0, `valid_to from empty to 2026-12-31 was refused:\n${once.stderr}`); // К5: "промяната минава"
    const twice = ownerTx(
      pg.name,
      [
        `update app.deadline_rules set valid_to = '2026-12-31' where id = '${id}';`,
        `update app.deadline_rules set valid_to = '2027-01-31' where id = '${id}';`, // К5: "от 2026-12-31 на 2027-01-31"
      ].join('\n'),
    );
    assertTriggerRefused(twice, 'a second change of valid_to'); // К5: "тригерът отказва"
  });

  test('К5: superseded_by_id may go once from empty to a version; a second change of it is refused', () => {
    const id = ruleId('pit_tax');
    const other = ruleId('nra_forms_1_6');
    // The correction of ADR-006 §2: a new row with the same code and dates and supersedes_id to the old one.
    const correction = copyRow('deadline_rules', id, `jsonb_build_object('id', '${PROBE_A}', 'version', r.version + 1, 'supersedes_id', r.id, 'superseded_by_id', null)`);
    const fill = `update app.deadline_rules set superseded_by_id = '${PROBE_A}' where id = '${id}';`;
    const once = ownerTx(pg.name, [correction, fill].join('\n'));
    assert.equal(once.status, 0, `superseded_by_id from empty to a version was refused:\n${once.stderr}`); // К5: "промяната минава"
    const twice = ownerTx(pg.name, [correction, fill, `update app.deadline_rules set superseded_by_id = '${other}' where id = '${id}';`].join('\n'));
    assertTriggerRefused(twice, 'a second change of superseded_by_id'); // К5: "сменя същата колона още веднъж"
  });

  // ----- К6 -------------------------------------------------------------------------------------------------

  test('К6: EXCLUDE refuses a second version of the VAT rule in force on a day of the first', () => {
    const id = ruleId('vat_return');
    // A second version from 2026-06-01, without an end: it overlaps the first (from 2026-01-01, without an end).
    const second = copyRow('deadline_rules', id, `jsonb_build_object('id', '${PROBE_A}', 'version', r.version + 1, 'valid_from', '2026-06-01', 'valid_to', null, 'supersedes_id', null, 'superseded_by_id', null)`);
    const r = ownerTx(pg.name, second);
    assert.notEqual(r.status, 0, 'a second overlapping version of vat_return was accepted'); // К6: "EXCLUDE я отказва"
    assert.match(r.stderr, EXCLUSION_VIOLATION, `the second version was refused, but not by an EXCLUDE constraint:\n${r.stderr}`); // К6; ADR-006 §2
  });

  test('К6: a correction with the same code and dates and supersedes_id to the old version passes', () => {
    const id = ruleId('vat_return');
    const correction = copyRow('deadline_rules', id, `jsonb_build_object('id', '${PROBE_A}', 'version', r.version + 1, 'supersedes_id', r.id, 'superseded_by_id', null)`);
    // ADR-006 §2 and §4: the new row goes in and the old one gets superseded_by_id, in the same migration.
    const r = ownerTx(pg.name, [correction, `update app.deadline_rules set superseded_by_id = '${PROBE_A}' where id = '${id}';`].join('\n'));
    assert.equal(r.status, 0, `the correction of vat_return was refused:\n${r.stderr}`); // К6: "тогава тя минава"
  });

  // ----- К7 -------------------------------------------------------------------------------------------------

  for (const role of ['app_api', 'app_worker']) {
    // app_api logs in; app_worker (created by the INV-76 migration, without login) is reached by SET ROLE.
    const asRole = (statement) => {
      const script = role === 'app_api' ? ['begin;', statement, 'rollback;'] : ['begin;', `set local role ${role};`, statement, 'rollback;'];
      return psql(pg.name, script.join('\n'), role === 'app_api' ? 'app_api' : 'postgres');
    };

    for (const table of ['deadline_rules', 'holidays']) {
      test(`К7: ${role} may not INSERT, UPDATE or DELETE in ${table}, and may SELECT it`, () => {
        const attempts = {
          INSERT: `insert into app.${table} select * from app.${table} limit 1;`,
          UPDATE: `update app.${table} set source = source;`,
          DELETE: `delete from app.${table};`,
        };
        for (const [what, sql] of Object.entries(attempts)) {
          const r = asRole(sql);
          assert.notEqual(r.status, 0, `${role} could ${what} in app.${table}`); // К7: "базата отказва"
          assert.match(r.stderr, PERMISSION_DENIED, `${what} by ${role} in app.${table} was refused, but not for lack of the right:\n${r.stderr}`); // К7; ADR-006 §2 "само SELECT"
        }
        const sel = asRole(`select count(*) from app.${table};`);
        assert.equal(sel.status, 0, `${role} could not SELECT app.${table}:\n${sel.stderr}`); // К7: "SELECT минава"
        assert.ok(Number(sel.stdout.trim()) > 0, `${role} sees no rows of app.${table}`); // К7; ADR-003 §2 "политика само за четене"
      });
    }
  }

  test('К7: anon and authenticated have no right on deadline_rules and holidays', () => {
    const privs = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
    const granted = [];
    for (const role of ['anon', 'authenticated']) {
      for (const table of ['deadline_rules', 'holidays']) {
        for (const p of privs) {
          const [{ ok }] = rows(pg.name, `select has_table_privilege('${role}', 'app.${table}', '${p}') as ok`);
          if (ok) granted.push(`${role} ${p} app.${table}`);
        }
      }
    }
    assert.deepEqual(granted, []); // К7: "anon и authenticated нямат права"
  });

  test('К7: the role check of INV-76 is green with the new tables', { timeout: 150_000 }, () => {
    const r = spawnSync('pnpm', ['--filter', '@invoicely/db', 'run', 'check:roles'], { cwd: root, env, encoding: 'utf8', timeout: 120_000 });
    assert.equal(r.status, 0, `the role check is red:\n${`${r.stdout}\n${r.stderr}`.slice(-3000)}`); // К7
  });

  // ----- К9 -------------------------------------------------------------------------------------------------

  for (const table of ['deadline_rules', 'holidays']) {
    test(`К9: app.${table} matches packages/db/reference/${table}.json row by row, with the ids`, () => {
      const file = readReference(table);
      assert.ok(Array.isArray(file) && file.length > 0, `packages/db/reference/${table}.json has no rows`); // К9; ADR-006 §4
      const db = rows(pg.name, `select to_jsonb(t) as r from app.${table} t`).map((x) => x.r);
      assert.equal(db.length, file.length, `app.${table} has ${db.length} rows, the file ${file.length}`); // К9: "ред по ред"
      const byId = new Map(db.map((r) => [r.id, r]));
      for (const row of file) {
        for (const c of [...COMMON, ...OWN[table]]) assert.ok(c in row, `a row of ${table}.json has no ${c}`); // К9; ADR-006 §2
        const inDb = byId.get(row.id);
        assert.ok(inDb, `app.${table} has no row with the id ${row.id} of the file`); // К9: "с id-тата"
        for (const [k, v] of Object.entries(row)) assert.deepEqual(inDb[k], v, `app.${table} ${row.id}: ${k} differs from the file`); // К9
      }
    });
  }

  test('К9: the reference check is green on the migrated database', { timeout: 150_000 }, () => {
    const r = spawnSync('pnpm', ['--filter', '@invoicely/db', 'run', 'check:reference'], { cwd: root, env, encoding: 'utf8', timeout: 120_000 });
    assert.equal(r.status, 0, `the reference check is red on the migrated database:\n${`${r.stdout}\n${r.stderr}`.slice(-3000)}`); // К9
  });

  test('К9: a row changed only in the file makes the reference check red', { timeout: 150_000 }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'inv81-reference-'));
    tmpDirs.push(dir);
    cpSync(referenceDir, dir, { recursive: true });
    const holidays = JSON.parse(readFileSync(join(dir, 'holidays.json'), 'utf8'));
    const row = holidays.find((h) => h.date === '2026-12-25');
    assert.ok(row, 'holidays.json has no row for 2026-12-25'); // К3
    row.title = `${row.title} (сменено само във файла)`;
    writeFileSync(join(dir, 'holidays.json'), JSON.stringify(holidays, null, 2));
    const r = spawnSync('pnpm', ['--filter', '@invoicely/db', 'run', 'check:reference', dir], { cwd: root, env, encoding: 'utf8', timeout: 120_000 });
    const out = `${r.stdout}\n${r.stderr}`;
    assert.notEqual(r.status, 0, `the reference check is green although holidays.json differs from the database:\n${out.slice(-3000)}`); // К9: "прави проверката червена"
    assert.match(out, /holidays/, `the reference check does not name the table holidays:\n${out.slice(-3000)}`); // К9
  });
});
