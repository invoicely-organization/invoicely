import { sql, type SQL } from 'drizzle-orm';
import { type AnyPgColumn, integer, pgSchema, timestamp, uuid } from 'drizzle-orm/pg-core';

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

// `"column" in ('a', 'b')` for a CHECK built from an enum array of packages/shared (ADR-003 §1). The column is not
// qualified with the table, so the CHECK reads the same in the generated SQL as in psql.
export function oneOf(column: AnyPgColumn, values: readonly string[]): SQL {
  const list = sql.join(
    values.map((v) => sql.raw(`'${v.replaceAll("'", "''")}'`)),
    sql.raw(', '),
  );
  return sql`${sql.identifier(column.name)} in (${list})`;
}
