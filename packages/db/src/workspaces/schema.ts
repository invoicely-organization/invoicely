// The tables of module workspaces (ADR-011): users, workspaces, workspace_members, invitations, company_access. Columns:
// ADR-003 §3. RLS, the grants and the audit triggers of these tables are in the SQL migrations (ADR-003 §23).
import { WORKSPACE_MEMBER_ROLES } from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, index, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { app, editableRowColumns, oneOf } from '../app-schema.js';

// Exported so that drizzle-kit creates the schema in the first migration.
export { app };

// The id is the same as the user's id in Supabase Auth.
export const users = app.table('users', {
  ...editableRowColumns(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull(),
});

// "Кантора" (Речник). A closed workspace is not shown and takes no invitations (ADR-004).
export const workspaces = app.table('workspaces', {
  ...editableRowColumns(),
  name: text('name').notNull(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  // Who made the last change; with updated_at it is the "кой и кога" of a 409 VERSION_CONFLICT (ADR-001 §11). Empty
  // until the first change.
  updatedBy: uuid('updated_by'),
});

// A person is a member of a workspace once (UNIQUE (workspace_id, user_id)); there is no UNIQUE on user_id alone,
// because one person may be in several workspaces (ADR-003 §3).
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
    role: text('role', { enum: WORKSPACE_MEMBER_ROLES }).notNull(),
    allCompanies: boolean('all_companies').notNull(),
  },
  (t) => [
    unique('workspace_members_workspace_id_user_id_key').on(t.workspaceId, t.userId),
    index('workspace_members_user_id_idx').on(t.userId),
    check('workspace_members_role_check', oneOf(t.role, WORKSPACE_MEMBER_ROLES)),
  ],
);

// The kind of an invitation (ADR-004 "Покани"): to the team (`accountant`, in v1 always with all companies and the
// rights of the one who invites) or as the owner of exactly one company (`company_owner`). Kept here, not in
// packages/shared, as COMPANY_ACCESS_ROLES below.
export const INVITATION_ROLES = ['accountant', 'company_owner'] as const;
export type InvitationRole = (typeof INVITATION_ROLES)[number];

// "Покана" (Речник; ADR-004 "Покани", ADR-003 §3): to the team (role accountant, in v1 always with all companies) or as
// the owner of one company (role company_owner with company_id). Only the hash of the token is kept, so the link cannot
// be rebuilt from the database (INV-85 К3). Valid 7 days, used once (accepted_at); a cancelled one has cancelled_at.
// (created_by, idempotency_key): a repeated request with the same Idempotency-Key makes no second invitation; the
// answer is not kept in idempotency_keys, because it holds the link. company_id points to app.companies (module
// companies); the foreign key is in the migration.
export const invitations = app.table(
  'invitations',
  {
    ...editableRowColumns(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    email: text('email').notNull(),
    role: text('role', { enum: INVITATION_ROLES }).notNull(),
    allCompanies: boolean('all_companies').notNull(),
    companyId: uuid('company_id'),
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
    check('invitations_role_check', oneOf(t.role, INVITATION_ROLES)),
    check('invitations_company_check', sql`(${t.role} = 'company_owner') = (${t.companyId} is not null)`),
  ],
);

// The role of a user in one company (ADR-004 "Роли"): `accountant` works with the company, `company_owner` only views
// his own (after v1). Kept here, not in packages/shared, until a "Договор" task puts the access into the contract.
export const COMPANY_ACCESS_ROLES = ['accountant', 'company_owner'] as const;
export type CompanyAccessRole = (typeof COMPANY_ACCESS_ROLES)[number];

// "Достъп до фирма" (Речник): the right of one user to one company, with a role. The access guard of the api and RLS
// check only this table (ADR-004 "Достъпът е запис на ниво фирма"). One active access of a user to a company; a revoked
// one keeps revoked_at. company_id points to app.companies (module companies); the foreign key is in the migration, so
// this schema does not import the tables of another module.
export const companyAccess = app.table(
  'company_access',
  {
    ...editableRowColumns(),
    companyId: uuid('company_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    role: text('role', { enum: COMPANY_ACCESS_ROLES }).notNull(),
    grantedBy: uuid('granted_by').notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('company_access_company_id_user_id_key').on(t.companyId, t.userId).where(sql`revoked_at is null`),
    index('company_access_user_id_company_id_idx').on(t.userId, t.companyId),
    check('company_access_role_check', oneOf(t.role, COMPANY_ACCESS_ROLES)),
  ],
);
