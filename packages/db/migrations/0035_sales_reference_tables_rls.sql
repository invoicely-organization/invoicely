-- The reference data of the sales (INV-119): the two tables of 0034 as reference tables (ADR-006 §2; ADR-003 §2, §4):
-- the common constraints, the EXCLUDE against overlapping versions, SELECT only for app_api and app_worker, RLS with a
-- read-only policy, the trigger that lets a row change only valid_to and superseded_by_id, and the audit trigger, all
-- from app.make_reference_table of 0003. Runs as app_owner.

-- The VAT treatments (ADR-011: owned by chart).
CALL app.make_reference_table('vat_treatments');
--> statement-breakpoint
-- The kinds of documents with the code of the VAT journals (ADR-011: owned by documents).
CALL app.make_reference_table('document_kinds');
