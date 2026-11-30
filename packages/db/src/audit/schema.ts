// The table of module audit (ADR-011): audit_log, written only by the audit trigger and app.audit_event(...) with the
// rights of the role audit_writer (ADR-003 §19).
//
// Drizzle cannot say PARTITION BY, so drizzle-kit does not generate this table (drizzle.config.ts leaves this file
// out): the table, its monthly parts, its policies and the functions that write it are in the hand-written migration
// migrations/0001_closed_database.sql. This file describes the same columns for typed reads.
import { AUDIT_ACTIONS, AUDIT_ACTOR_KINDS } from '@invoicely/shared';
import { jsonb, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { app } from '../app-schema.js';

export const auditLog = app.table(
  'audit_log',
  {
    id: uuid('id').notNull(),
    // The partition key (one part per month): it is part of the primary key, as Postgres asks of a partitioned table.
    at: timestamp('at', { withTimezone: true }).notNull(),
    actorKind: text('actor_kind', { enum: AUDIT_ACTOR_KINDS }).notNull(),
    actorUserId: uuid('actor_user_id'),
    workspaceId: uuid('workspace_id'),
    companyId: uuid('company_id'),
    tableName: text('table_name'),
    rowId: uuid('row_id'),
    action: text('action', { enum: AUDIT_ACTIONS }).notNull(),
    // insert: the new row; update: only the changed fields, {"field": [old, new]}; delete: the old row; event: details.
    changes: jsonb('changes'),
    eventKind: text('event_kind'),
    requestId: text('request_id'),
  },
  (t) => [primaryKey({ columns: [t.id, t.at] })],
);
