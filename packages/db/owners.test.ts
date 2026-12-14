// Every table packages/db exports has exactly one owner in owners.ts, and owners.ts names no table that does not exist.
// The exported tables are read from the "exports" of package.json, so a new schema file is checked without editing
// this test.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, test } from 'vitest';
import { owners } from './owners.js';

const pkgDir = dirname(fileURLToPath(import.meta.url));

async function exportedTables(): Promise<string[]> {
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as { exports: Record<string, string> };
  const names = new Set<string>();
  for (const file of Object.values(pkg.exports).filter((f) => f.endsWith('/schema.ts'))) {
    const mod = (await import(join(pkgDir, file))) as Record<string, unknown>;
    for (const value of Object.values(mod)) if (is(value, PgTable)) names.add(getTableName(value));
  }
  return [...names].sort();
}

const listed = Object.entries(owners as Readonly<Record<string, readonly string[]>>).flatMap(([owner, tables]) =>
  tables.map((table) => ({ owner, table })),
);

describe('owners.ts and the tables of packages/db', () => {
  test('the schema exports tables at all', async () => {
    expect((await exportedTables()).length).toBeGreaterThan(0);
  });

  test('every exported table has an owner', async () => {
    const owned = new Set(listed.map((l) => l.table));
    expect((await exportedTables()).filter((t) => !owned.has(t))).toEqual([]);
  });

  test('no table has two owners', () => {
    const owner = new Map<string, string>();
    const twice: string[] = [];
    for (const l of listed) {
      const first = owner.get(l.table);
      if (first !== undefined) twice.push(`${l.table}: ${first} and ${l.owner}`);
      owner.set(l.table, l.owner);
    }
    expect(twice).toEqual([]);
  });

  test('owners.ts names only tables that exist', async () => {
    const exported = new Set(await exportedTables());
    expect(listed.filter((l) => !exported.has(l.table)).map((l) => `${l.owner}: ${l.table}`)).toEqual([]);
  });
});
