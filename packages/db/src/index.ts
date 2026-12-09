// Drizzle schema and data access for Supabase Postgres. The tables are exported per module (ADR-011):
// `@invoicely/db/workspaces` (users, workspaces, workspace_members, invitations, company_access),
// `@invoicely/db/audit` (audit_log), `@invoicely/db/files` (files),
// `@invoicely/db/periods` (the reference tables deadline_rules and holidays), `@invoicely/db/chart` (chart_accounts and
// the reference tables chart_templates and vat_treatments), `@invoicely/db/tasks` (deadlines, tasks,
// company_states), `@invoicely/db/counterparties` (counterparties, counterparty_ibans, vies_checks),
// `@invoicely/db/documents` (products and the reference table document_kinds), `@invoicely/db/invoicing` (number_sequences, issued_numbers) and
// `@invoicely/db/jobs` (operations, of common/jobs). The SQL migrations are in migrations/, the
// rows of the reference tables in reference/, the checks in scripts/ (check-roles, check-reference,
// check-reference-migrations).
export {};
