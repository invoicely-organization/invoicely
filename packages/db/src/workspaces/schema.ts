// The tables of module workspaces. RLS, the grants and the audit triggers of these tables are in the SQL migrations.
import { sql } from 'drizzle-orm';
import { boolean, check, index, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { app, editableRowColumns } from '../app-schema.js';

// Exported so that drizzle-kit creates the schema in the first migration.
export { app };

// The id is the same as the user's id in Supabase Auth.
export const users = app.table('users', {
  ...editableRowColumns(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull(),
});

// A workspace: where the companies live and the people who work with them. created_by is who created it, only for
// „Твоето пространство“ or „на …“; it gives no right (ADR-0002).
export const workspaces = app.table('workspaces', {
  ...editableRowColumns(),
  name: text('name').notNull(),
  // Who made the last change; with updated_at it is the "кой и кога" of a 409 VERSION_CONFLICT. Empty
  // until the first change.
  updatedBy: uuid('updated_by'),
});

// A person is a member of a workspace once (UNIQUE (workspace_id, user_id)); there is no UNIQUE on user_id alone,
// because one person may be in several workspaces (ADR-0002). There are no roles: a member with all_companies has an
// access to every company of the workspace, also the future ones, and manages the workspace; another member has
// accesses only to his chosen companies.
export const workspaceMembers = app.table(
  'workspace_members',
  {
    ...editableRowColumns(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    allCompanies: boolean('all_companies').notNull(),
  },
  (t) => [
    unique('workspace_members_workspace_id_user_id_key').on(t.workspaceId, t.userId),
    index('workspace_members_user_id_idx').on(t.userId),
  ],
);

// An invitation to a workspace, with all companies or with the chosen ones (company_ids: at least one, of the same
// workspace; the policy of the insert checks the workspace, as companies are never deleted). Only the hash of the token is kept, so the link cannot be rebuilt
// from the database. Valid 7 days, used once (accepted_at); a cancelled one has cancelled_at.
// (created_by, idempotency_key): a repeated request with the same Idempotency-Key makes no second invitation; the
// answer is not kept in idempotency_keys, because it holds the link.
export const invitations = app.table(
  'invitations',
  {
    ...editableRowColumns(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    email: text('email').notNull(),
    allCompanies: boolean('all_companies').notNull(),
    companyIds: uuid('company_ids').array().notNull().default(sql`'{}'::uuid[]`),
    tokenHash: text('token_hash').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedBy: uuid('accepted_by'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by'),
  },
  (t) => [
    unique('invitations_token_hash_key').on(t.tokenHash),
    unique('invitations_created_by_idempotency_key_key').on(t.createdBy, t.idempotencyKey),
    index('invitations_workspace_id_idx').on(t.workspaceId),
    check(
      'invitations_scope_check',
      sql`(${sql.identifier(t.allCompanies.name)} and cardinality(${sql.identifier(t.companyIds.name)}) = 0)
        or (not ${sql.identifier(t.allCompanies.name)} and cardinality(${sql.identifier(t.companyIds.name)}) > 0)`,
    ),
  ],
);

// Access: the right of one user to one company, yes or no, to do everything in it. The access guard of the api and RLS
// check only this table (ADR-0002, ADR-0005). One active access of a user to a company; a revoked one keeps
// revoked_at. company_id points to app.companies (module companies); the foreign key is in the migration, so
// this schema does not import the tables of another module.
export const companyAccess = app.table(
  'company_access',
  {
    ...editableRowColumns(),
    companyId: uuid('company_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    grantedBy: uuid('granted_by').notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('company_access_company_id_user_id_key').on(t.companyId, t.userId).where(sql`revoked_at is null`),
    index('company_access_user_id_company_id_idx').on(t.userId, t.companyId),
  ],
);
