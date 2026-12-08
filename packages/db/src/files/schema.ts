// The table of module files (ADR-011, L0): `files` (INV-125; ADR-003 §6). The foreign key to app.companies, RLS, the
// grants and the audit trigger are in the SQL migration, so this schema does not import the tables of another module.
import { sql } from 'drizzle-orm';
import { bigint, check, text, unique, uuid } from 'drizzle-orm/pg-core';
import { app, rowColumns } from '../app-schema.js';

// A file of a company kept in Storage (ADR-003 §6): where it is (`storage_path`, "{companyId}/{sha256}"), what it is
// (`sha256` of its bytes, `mime`, `size` in bytes) and the name it came with. The same bytes are one file in a company:
// a second store gives the first record (INV-125 К2). A row is never changed and never deleted.
export const files = app.table(
  'files',
  {
    ...rowColumns(),
    companyId: uuid('company_id').notNull(),
    storagePath: text('storage_path').notNull(),
    sha256: text('sha256').notNull(),
    mime: text('mime').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    originalName: text('original_name').notNull(),
  },
  (t) => [
    unique('files_company_id_sha256_key').on(t.companyId, t.sha256),
    check('files_sha256_check', sql`${sql.identifier(t.sha256.name)} ~ '^[0-9a-f]{64}$'`),
    check('files_size_check', sql`${sql.identifier(t.size.name)} >= 0`),
  ],
);
