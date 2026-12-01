// Drizzle schema and data access for Supabase Postgres. The tables are exported per module (ADR-011):
// `@invoicely/db/workspaces` (users, workspaces, workspace_members, invitations, company_access),
// `@invoicely/db/audit` (audit_log) and
// `@invoicely/db/periods` (the reference tables deadline_rules and holidays). The SQL migrations are in migrations/, the
// rows of the reference tables in reference/, the checks in scripts/ (check-roles, check-reference,
// check-reference-migrations).
export {};
