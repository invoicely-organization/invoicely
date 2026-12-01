// The table of common/jobs (ADR-011 infrastructure): `operations` (ADR-003 §19; ADR-002 §6, §8 "Дълги операции"). INV-87
// reads it: a company with an operation queued or running is not moved (ADR-004 S12 т. 5). The routes that make
// operations write it with their tasks; the first is the refresh of a company (INV-86, tasks.refresh). RLS, the grants,
// the foreign key to the company and the audit trigger are in the SQL migrations.
import { JOB_STATUSES } from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { app, oneOf } from '../app-schema.js';

// "Операция" (Речник): one long operation that was asked for. Its id is the `jobId` of the API; pg-boss cleans its own
// jobs, the operation stays, so its status is read from here. `requested_by` is empty for one the system started.
// company_id points to app.companies (module companies); the foreign key is in the migration, so this schema does not
// import the tables of a module.
export const operations = app.table(
  'operations',
  {
    id: uuid('id').primaryKey(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    requestedBy: uuid('requested_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    version: integer('version').notNull().default(1),
    companyId: uuid('company_id').notNull(),
    kind: text('kind').notNull(),
    status: text('status', { enum: JOB_STATUSES }).notNull().default('queued'),
    // { done, total }: "47 от 120".
    progress: jsonb('progress'),
    result: jsonb('result'),
    // { code, message } of a failed operation.
    error: jsonb('error'),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    index('operations_company_id_status_idx').on(t.companyId, t.status),
    // INV-86 К12: one refresh of a company queued or running at a time, so a second press gets the jobId of the first.
    uniqueIndex('operations_one_refresh_key')
      .on(t.companyId)
      .where(sql`kind = 'tasks.refresh' and status in ('queued', 'running')`),
    check('operations_status_check', oneOf(t.status, JOB_STATUSES)),
  ],
);
