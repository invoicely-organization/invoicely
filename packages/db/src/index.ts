// Drizzle schema and data access for Supabase Postgres. The tables are exported per module as
// `@invoicely/db/<module>`; which module owns which table is only in owners.ts (ADR-0004). The SQL migrations are in
// migrations/, the rows of the reference tables in reference/, the checks in scripts/ (check-roles, check-reference,
// check-reference-migrations).
export {};
