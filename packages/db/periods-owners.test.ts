// INV-81 К1 (the part without a database): "в packages/db/owners.ts собственик и на двете е periods", and packages/db
// exports both tables for module periods, in schema app.
// ADR-011: deadline_rules and holidays belong to periods; "packages/db изнася таблиците на всеки модул отделно
// (@invoicely/db/documents)". The database part of К1 (columns, non-empty source) is in e2e/reference-data.test.mjs.
//
// Contract assumed (the task names the tables, not the entry point): packages/db/package.json exports "./periods" (as
// "./workspaces" and "./audit" today), and that file exports the Drizzle tables deadline_rules and holidays.
import { describe, expect, test } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { is } from 'drizzle-orm';
import { owners } from './owners.js';

const pkgDir = dirname(fileURLToPath(import.meta.url));

function ownersOf(table: string): string[] {
  return Object.entries(owners as Readonly<Record<string, readonly string[]>>)
    .filter(([, tables]) => tables.includes(table))
    .map(([owner]) => owner);
}

async function periodsTables(): Promise<Map<string, string | undefined>> {
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as { exports?: Record<string, unknown> };
  const target = pkg.exports?.['./periods'];
  expect(typeof target, 'packages/db/package.json does not export "./periods"').toBe('string');
  const file = join(pkgDir, String(target));
  expect(existsSync(file), `packages/db exports ./periods as ${String(target)}, which is not on disk`).toBe(true);
  const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
  const tables = new Map<string, string | undefined>();
  for (const value of Object.values(mod)) {
    if (is(value, PgTable)) {
      const config = getTableConfig(value);
      tables.set(config.name, config.schema);
    }
  }
  return tables;
}

describe('К1: deadline_rules and holidays belong to module periods', () => {
  test('К1: owners.ts names periods as the only owner of deadline_rules and of holidays', () => {
    expect(ownersOf('deadline_rules')).toEqual(['periods']); // К1; ADR-011 row L0 periods
    expect(ownersOf('holidays')).toEqual(['periods']); // К1; ADR-011 row L0 periods
  });

  test('К1: @invoicely/db/periods exports the tables deadline_rules and holidays in schema app', async () => {
    const tables = await periodsTables();
    expect(tables.get('deadline_rules'), 'packages/db/periods does not export app.deadline_rules').toBe('app'); // К1; ADR-003 §2
    expect(tables.get('holidays'), 'packages/db/periods does not export app.holidays').toBe('app'); // К1; ADR-003 §2
  });
});
