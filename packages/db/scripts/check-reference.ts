// The reference tables against their files (ADR-006 §4: "CI прилага всички миграции върху празна база и сравнява
// справочните таблици с файловете"), on a migrated database:
//   pnpm --filter @invoicely/db run check:reference [dir]
// with MIGRATIONS_DATABASE_URL (or DATABASE_URL). dir holds one <table>.json per reference table (default:
// packages/db/reference): a JSON array of rows, keys = the columns except created_at, values as to_jsonb gives them.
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
  const files = new Set(readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -'.json'.length)));
  for (const table of REFERENCE_TABLES) {
    const inDb = existing.has(table);
    const file = join(dir, `${table}.json`);
    if (!inDb && !files.has(table)) continue;
    if (!inDb) {
      violations.push(`${table}: ${table}.json has no table app.${table}`);
      continue;
    }
    if (!existsSync(file)) {
      violations.push(`${table}: app.${table} has no file ${table}.json`);
      continue;
    }
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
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
