// Drizzle schema and data access for Supabase Postgres. The tables are exported per module (ADR-011):
// `@invoicely/db/workspaces` (users, workspaces, workspace_members, invitations, company_access),
// `@invoicely/db/audit` (audit_log), `@invoicely/db/files` (files),
// `@invoicely/db/companies` (companies, bank_accounts), `@invoicely/db/counterparties` (counterparties,
// counterparty_ibans, vies_checks), `@invoicely/db/documents` (documents, document_lines, products and the reference
// tables document_kinds and vat_treatments), `@invoicely/db/invoicing` (number_sequences, issued_numbers) and
// `@invoicely/db/jobs` (operations, of common/jobs). The SQL migrations are in migrations/, the
// rows of the reference tables in reference/, the checks in scripts/ (check-roles, check-reference,
// check-reference-migrations).
export {};
