// The tables of module invoicing: `number_sequences` and `issued_numbers` (ADR-0001). The foreign key to app.companies,
// RLS, the grants, the audit trigger and the trigger that refuses a DELETE of an issued number are in the SQL migration,
// so this schema does not import the tables of another module.
import { SEQUENCE_KINDS } from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { bigint, check, foreignKey, integer, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { app, editableRowColumns, oneOf, rowColumns } from '../app-schema.js';

// A number of a document is 10 digits with leading zeros (ППЗДДС чл. 78, ал. 3); in the database it is a
// whole number, and `width` says how many digits the text has.
export const SEQUENCE_WIDTH = 10;
export const MAX_SEQUENCE_NUMBER = 9_999_999_999;

// Where a number of a sequence comes from: issued here, an uploaded outgoing document of another
// software, or the import of the start.
export const ISSUED_NUMBER_ORIGINS = ['platform', 'external', 'import'] as const;
// A void number stays in its sequence and fills the gap (ADR-0001).
export const ISSUED_NUMBER_STATUSES = ['issued', 'void'] as const;

// A sequence: one per company and kind. `last_number` is the counter: the next document gets it plus one, and it
// never goes back. The row is made when the start number is set, or when the sequence first learns a number from
// elsewhere (another software or the import); until `start_number_set_at` no number is taken here.
export const numberSequences = app.table(
  'number_sequences',
  {
    ...editableRowColumns(),
    companyId: uuid('company_id').notNull(),
    kind: text('kind').notNull(),
    lastNumber: bigint('last_number', { mode: 'number' }).notNull().default(0),
    width: integer('width').notNull().default(SEQUENCE_WIDTH),
    startNumberSetAt: timestamp('start_number_set_at', { withTimezone: true }),
  },
  (t) => [
    unique('number_sequences_company_id_kind_key').on(t.companyId, t.kind),
    // The key the issued numbers point to: a link between tables of a company includes the company (ADR-0005).
    unique('number_sequences_company_id_id_key').on(t.companyId, t.id),
    check('number_sequences_kind_check', oneOf(t.kind, SEQUENCE_KINDS)),
    check('number_sequences_last_number_check', sql`${sql.identifier(t.lastNumber.name)} between 0 and ${sql.raw(String(MAX_SEQUENCE_NUMBER))}`),
    check('number_sequences_width_check', sql`${sql.identifier(t.width.name)} = ${sql.raw(String(SEQUENCE_WIDTH))}`),
  ],
);

// Every number a sequence knows. A number is once in its sequence and is never deleted: a void one keeps its row with
// the reason, who and when (ADR-0001). The foreign key (company_id, document_id) to `documents` is in the SQL
// migration, so this schema does not import the tables of another module.
export const issuedNumbers = app.table(
  'issued_numbers',
  {
    ...rowColumns(),
    companyId: uuid('company_id').notNull(),
    sequenceId: uuid('sequence_id').notNull(),
    number: bigint('number', { mode: 'number' }).notNull(),
    documentId: uuid('document_id'),
    origin: text('origin').notNull(),
    status: text('status').notNull().default('issued'),
    voidReason: text('void_reason'),
    voidedBy: uuid('voided_by'),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
  },
  (t) => [
    unique('issued_numbers_company_id_sequence_id_number_key').on(t.companyId, t.sequenceId, t.number),
    foreignKey({
      name: 'issued_numbers_sequence_fk',
      columns: [t.companyId, t.sequenceId],
      foreignColumns: [numberSequences.companyId, numberSequences.id],
    }),
    check('issued_numbers_number_check', sql`${sql.identifier(t.number.name)} between 1 and ${sql.raw(String(MAX_SEQUENCE_NUMBER))}`),
    check('issued_numbers_origin_check', oneOf(t.origin, ISSUED_NUMBER_ORIGINS)),
    check('issued_numbers_status_check', oneOf(t.status, ISSUED_NUMBER_STATUSES)),
    // A void number has its reason, who and when; an issued one has none of them.
    check(
      'issued_numbers_void_check',
      sql`(${sql.identifier(t.status.name)} = 'void') = (${sql.identifier(t.voidReason.name)} is not null and ${sql.identifier(t.voidedBy.name)} is not null and ${sql.identifier(t.voidedAt.name)} is not null)`,
    ),
  ],
);
