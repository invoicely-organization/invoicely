// The reference tables against their files (ADR-006 §4: "CI прилага всички миграции върху празна база и сравнява
// справочните таблици с файловете"), on a migrated database:
//   pnpm --filter @invoicely/db run check:reference [dir]
// with MIGRATIONS_DATABASE_URL (or DATABASE_URL). dir holds one <table>.json per reference table (default:
// packages/db/reference): a JSON array of rows, keys = the columns except created_at, values as to_jsonb gives them.
// A table whose source is a sheet has <table>.csv instead (chart_templates, INV-77): RFC 4180 with a header row of the
// column names; an empty cell is null and `version` is a number.
// Every reference table in the database has its file and the same rows, by id; every file has its table. Exit code 0
// when green; 1 with one line per difference (naming the table) when red; 2 when the check could not run.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { Client } from 'pg';
import { REFERENCE_TABLES } from '../src/reference-tables.ts';

const DEFAULT_DIR = fileURLToPath(new URL('../reference', import.meta.url));
// Written by the database when the seed migration runs, so it is not in the file.
const NOT_IN_FILE = new Set(['created_at']);

type Row = Record<string, unknown>;

// JSON with the keys of every object sorted, so that two equal values give the same text.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

// The cells of an RFC 4180 text: a field with a comma, a quote or a line break is in double quotes, a quote is doubled.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

// The rows of <table>.csv as the rows of a <table>.json: an empty cell is null, `version` a number.
function csvRows(text: string): Row[] {
  const [header = [], ...body] = parseCsv(text);
  return body.map((cells) =>
    Object.fromEntries(
      header.map((column, i) => {
        const cell = cells[i] ?? '';
        return [column, cell === '' ? null : column === 'version' ? Number(cell) : cell];
      }),
    ),
  );
}

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function compare(table: string, fileRows: readonly Row[], dbRows: readonly Row[]): string[] {
  const out: string[] = [];
  const byId = new Map(dbRows.map((r) => [String(r['id']), r]));
  const seen = new Set<string>();
  for (const fileRow of fileRows) {
    const id = String(fileRow['id']);
    if (seen.has(id)) out.push(`${table}: the file has the id ${id} twice`);
    seen.add(id);
    const dbRow = byId.get(id);
    if (dbRow === undefined) {
      out.push(`${table}: the row ${id} of the file is not in app.${table}`);
      continue;
    }
    const columns = new Set([...Object.keys(dbRow).filter((c) => !NOT_IN_FILE.has(c)), ...Object.keys(fileRow)]);
    for (const c of columns) {
      if (!(c in fileRow)) out.push(`${table} ${id}: the file has no column ${c}`);
      else if (!(c in dbRow)) out.push(`${table} ${id}: app.${table} has no column ${c}`);
      else if (canonical(fileRow[c]) !== canonical(dbRow[c])) {
        out.push(`${table} ${id}: ${c} is ${canonical(dbRow[c])} in the database and ${canonical(fileRow[c])} in the file`);
      }
    }
  }
  for (const id of byId.keys()) if (!seen.has(id)) out.push(`${table}: the row ${id} of app.${table} is not in the file`);
  return out;
}

async function check(client: Client, dir: string): Promise<string[]> {
  const violations: string[] = [];
  const existing = new Set(
    (
      await client.query<{ name: string }>(
        `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'app' and c.relkind in ('r', 'p') and c.relname = any($1::text[])`,
        [[...REFERENCE_TABLES]],
      )
    ).rows.map((r) => r.name),
  );
  const names = readdirSync(dir);
  const files = new Set(names.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -'.json'.length)));
  const sheets = new Set(names.filter((f) => f.endsWith('.csv')).map((f) => f.slice(0, -'.csv'.length)));
  for (const table of REFERENCE_TABLES) {
    const inDb = existing.has(table);
    const file = join(dir, `${table}.json`);
    const sheet = !files.has(table) && sheets.has(table);
    if (!inDb && !files.has(table) && !sheet) continue;
    if (!inDb) {
      violations.push(`${table}: ${table}.${sheet ? 'csv' : 'json'} has no table app.${table}`);
      continue;
    }
    if (!sheet && !existsSync(file)) {
      violations.push(`${table}: app.${table} has no file ${table}.json`);
      continue;
    }
    const parsed: unknown = sheet
      ? csvRows(readFileSync(join(dir, `${table}.csv`), 'utf8'))
      : JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(parsed) || !parsed.every(isRow)) {
      violations.push(`${table}: ${table}.json is not an array of rows`);
      continue;
    }
    const db = await client.query<{ r: Row }>(`select to_jsonb(t) as r from app.${table} t`);
    violations.push(...compare(table, parsed, db.rows.map((x) => x.r)));
  }
  for (const f of files) {
    if (!(REFERENCE_TABLES as readonly string[]).includes(f)) violations.push(`${f}: ${f}.json is not a reference table of src/reference-tables.ts`);
  }
  return violations;
}

async function main(): Promise<number> {
  const url = process.env['MIGRATIONS_DATABASE_URL'] ?? process.env['DATABASE_URL'];
  if (url === undefined || url.trim() === '') {
    console.error('check:reference: set MIGRATIONS_DATABASE_URL (or DATABASE_URL) of the database to check');
    return 2;
  }
  const dir = resolve(process.argv[2] ?? DEFAULT_DIR);
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
    const violations = await check(client, dir);
    if (violations.length === 0) {
      console.log(`check:reference: green, the reference tables match the files in ${dir}`);
      return 0;
    }
    console.error(`check:reference: red, ${violations.length} difference(s):`);
    for (const v of violations) console.error(`  - ${v}`);
    return 1;
  } catch (error) {
    console.error(`check:reference: could not run: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  } finally {
    await client.end().catch(() => undefined);
  }
}

process.exitCode = await main();
