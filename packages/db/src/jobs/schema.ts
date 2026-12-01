// The table of common/jobs (ADR-011 "Infrastructure"): `operations` (ADR-003 §19; ADR-002 §8 "Дълги операции"). One
// requested long operation: its id is the `jobId` of the api, created in the transaction of the job, under the RLS of
// its company. pg-boss deletes its old jobs; the operation stays, so the status is read from it. RLS, the grants, the
// foreign key to the company and the audit trigger are in the SQL migrations.
import { sql } from 'drizzle-orm';
import { check, index, jsonb, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { app, oneOf } from '../app-schema.js';

export const OPERATION_STATUSES = ['queued', 'running', 'succeeded', 'failed'] as const;
export type OperationStatus = (typeof OPERATION_STATUSES)[number];

export const operations = app.table(
  'operations',
  {
    id: uuid('id').primaryKey(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    companyId: uuid('company_id').notNull(),
    // The queue of the job: 'tasks.refresh'.
    kind: text('kind').notNull(),
    status: text('status', { enum: OPERATION_STATUSES }).notNull().default('queued'),
    // { done, total }; result and error by the kind (packages/shared jobs.ts).
    progress: jsonb('progress'),
    result: jsonb('result'),
    error: jsonb('error'),
    // Who asked for it; empty when the system did (the creation of a company, the night).
    requestedBy: uuid('requested_by'),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    index('operations_company_id_created_at_idx').on(t.companyId, t.createdAt),
    // INV-86 К12: one refresh of a company queued or running at a time, so a second press gets the jobId of the first.
    uniqueIndex('operations_one_refresh_key')
      .on(t.companyId)
      .where(sql`kind = 'tasks.refresh' and status in ('queued', 'running')`),
    check('operations_status_check', oneOf(t.status, OPERATION_STATUSES)),
  ],
);
