// The tables of module workspaces (ADR-011): users, workspaces, workspace_members. Columns: ADR-003 §3.
// RLS, the grants and the audit triggers of these tables are in the SQL migrations (ADR-003 §23).
import { WORKSPACE_MEMBER_ROLES } from '@invoicely/shared';
import { boolean, check, index, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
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
