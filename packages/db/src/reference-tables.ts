// The reference tables of ADR-006 §1: shared by all companies, one row per version, never changed except valid_to and
// superseded_by_id, written only by numbered seed migrations. The checks in scripts/ (check:roles, check:reference,
// check:reference-migrations) read this list. A new reference table is added here, in its module's schema with
// referenceColumns(), and set up by `CALL app.make_reference_table('<table>')` in its migration.
export const REFERENCE_TABLES = [
  'vat_treatments',
  'categories',
  'posting_rules',
  'parameters',
  'deadline_rules',
  'holidays',
  'document_kinds',
  'chart_templates',
] as const;

export type ReferenceTable = (typeof REFERENCE_TABLES)[number];

// The only two columns a reference row may change, once each, from empty to a value (ADR-006 §2).
export const REFERENCE_MUTABLE_COLUMNS = ['valid_to', 'superseded_by_id'] as const;
