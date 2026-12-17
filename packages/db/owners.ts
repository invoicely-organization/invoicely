// The owner of every table in schema `app`: module (or table-owning infrastructure folder) -> its tables.
// Only the owner writes a table; others read through its queries and write through its service (ADR-0004).
// owners.test.ts fails, and so CI, when a table packages/db exports has no owner or two, or when a table listed here
// does not exist. A new table goes here and into its module's schema together.
export const owners = {
  workspaces: ['users', 'workspaces', 'workspace_members', 'invitations', 'company_access'],
  audit: ['audit_log'],
  files: ['files', 'file_pages'],
  fx: ['fx_rates'],
  companies: ['companies', 'bank_accounts'],
  counterparties: ['counterparties', 'counterparty_ibans', 'vies_checks'],
  documents: ['documents', 'document_lines', 'document_vat_totals', 'document_kinds', 'vat_treatments', 'products'],
  invoicing: ['number_sequences', 'issued_numbers'],
  // Infrastructure (apps/api/src/common)
  'common/jobs': ['operations'],
  'common/idempotency': ['idempotency_keys'],
} as const satisfies Readonly<Record<string, readonly string[]>>;

export type Owner = keyof typeof owners;
