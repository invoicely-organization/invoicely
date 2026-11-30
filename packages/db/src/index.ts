// Drizzle schema and data access for Supabase Postgres. The tables are exported per module (ADR-011):
// `@invoicely/db/workspaces` (users, workspaces, workspace_members) and `@invoicely/db/audit` (audit_log). The SQL
// migrations are in migrations/, the role check in scripts/check-roles.ts.
export {};
