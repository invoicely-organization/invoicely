import { sql, type SQL } from 'drizzle-orm';
import { type AnyPgColumn, date, integer, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// Every table of the product is in schema `app`; `public` has no tables (ADR-003 §2, ADR-013 "Затворен Supabase").
export const app = pgSchema('app');

// ADR-003 §1: every row has an id (UUID v7, made by the application), created_at and created_by.
export function rowColumns() {
  return {
    id: uuid('id').primaryKey(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by').notNull(),
  };
}

// ADR-003 §1: a row that is edited also has updated_at and version; every change raises version by 1 and a request
// with an old version gets 409 (the service does it, not a trigger).
export function editableRowColumns() {
  return {
    ...rowColumns(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    version: integer('version').notNull().default(1),
  };
}

// ADR-006 §2: the common columns of every reference table. One row is one version of a code; a row is never changed
// except valid_to and superseded_by_id, once each, from empty. The constraints, the EXCLUDE, the trigger, the grants and
// the read-only policy come from `CALL app.make_reference_table('<table>')` in a hand-written migration
// (migrations/0003_reference_framework.sql); a new reference table is listed in src/reference-tables.ts.
// created_at is when the seed migration wrote the row; there is no created_by: only migrations write these tables.
export function referenceColumns() {
  return {
    id: uuid('id').primaryKey(),
    code: text('code').notNull(),
    version: integer('version').notNull(),
    validFrom: date('valid_from', { mode: 'string' }).notNull(),
    validTo: date('valid_to', { mode: 'string' }),
    supersedesId: uuid('supersedes_id'),
    supersededById: uuid('superseded_by_id'),
    source: text('source').notNull(),
    approvedBy: text('approved_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  };
}

// `"column" in ('a', 'b')` for a CHECK built from an enum array of packages/shared (ADR-003 §1). The column is not
// qualified with the table, so the CHECK reads the same in the generated SQL as in psql.
export function oneOf(column: AnyPgColumn, values: readonly string[]): SQL {
  const list = sql.join(
    values.map((v) => sql.raw(`'${v.replaceAll("'", "''")}'`)),
    sql.raw(', '),
  );
  return sql`${sql.identifier(column.name)} in (${list})`;
}
