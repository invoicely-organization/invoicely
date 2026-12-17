// The tables of module files: `files` and `file_pages`. The foreign key to app.companies, RLS, the
// grants and the audit trigger are in the SQL migration, so this schema does not import the tables of another module.
import { sql } from 'drizzle-orm';
import { bigint, check, foreignKey, integer, text, unique, uuid } from 'drizzle-orm/pg-core';
import { app, rowColumns } from '../app-schema.js';

// A file of a company kept in Storage: where it is (`storage_path`, "{companyId}/{sha256}"), what it is
// (`sha256` of its bytes, `mime`, `size` in bytes) and the name it came with. The same bytes are one file in a company:
// a second store gives the first record. A row is never changed; it is deleted only when no document and no page of
// another file points to it (the foreign keys refuse it otherwise).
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
    // The key the pages point to (ADR-0005).
    unique('files_company_id_id_key').on(t.companyId, t.id),
    check('files_sha256_check', sql`${sql.identifier(t.sha256.name)} ~ '^[0-9a-f]{64}$'`),
    check('files_size_check', sql`${sql.identifier(t.size.name)} >= 0`),
  ],
);

// A page of a file as an image: page `page_number` of the `page_count` pages of the PDF, or the one page of a picture.
// The image is a file of its own (`image_file_id`), `width` x `height` pixels: the size the scan and the screen both
// use, so a place on the page is the same for both. Only the first pages of a long file have a row.
export const filePages = app.table(
  'file_pages',
  {
    ...rowColumns(),
    companyId: uuid('company_id').notNull(),
    fileId: uuid('file_id').notNull(),
    pageNumber: integer('page_number').notNull(),
    pageCount: integer('page_count').notNull(),
    imageFileId: uuid('image_file_id').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
  },
  (t) => [
    unique('file_pages_file_id_page_number_key').on(t.fileId, t.pageNumber),
    foreignKey({ name: 'file_pages_file_fk', columns: [t.companyId, t.fileId], foreignColumns: [files.companyId, files.id] }),
    foreignKey({ name: 'file_pages_image_file_fk', columns: [t.companyId, t.imageFileId], foreignColumns: [files.companyId, files.id] }),
    check('file_pages_page_number_check', sql`${sql.identifier(t.pageNumber.name)} between 1 and ${sql.identifier(t.pageCount.name)}`),
    check('file_pages_size_check', sql`${sql.identifier(t.width.name)} > 0 and ${sql.identifier(t.height.name)} > 0`),
  ],
);
