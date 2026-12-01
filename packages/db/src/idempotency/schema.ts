// The table of common/idempotency (ADR-011 infrastructure): idempotency_keys (ADR-003 §18). A key is kept 7 days; the
// queue jobs.cleanup deletes the older ones (its own task). RLS, the grants and the audit trigger are in the SQL
// migrations.
import { integer, jsonb, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { app } from '../app-schema.js';

// The answer of a request with an Idempotency-Key (ADR-002 §8): the same key and body return it again; the same key
// with another body is 409 IDEMPOTENCY_KEY_REUSED.
export const idempotencyKeys = app.table(
  'idempotency_keys',
  {
    id: uuid('id').primaryKey(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    userId: uuid('user_id').notNull(),
    key: text('key').notNull(),
    companyId: uuid('company_id'),
    requestHash: text('request_hash').notNull(),
    responseStatus: integer('response_status').notNull(),
    responseBody: jsonb('response_body').notNull(),
  },
  (t) => [unique('idempotency_keys_user_id_key_key').on(t.userId, t.key)],
);
