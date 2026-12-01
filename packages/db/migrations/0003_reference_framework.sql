-- The framework of every reference table (INV-81; ADR-006 §2 and §4, ADR-003 §2 and §4). Runs as app_owner.
-- A reference table is made with the common columns (referenceColumns() in packages/db/src/app-schema.ts), listed in
-- packages/db/src/reference-tables.ts and set up with one line in its migration:
--   CALL app.make_reference_table('chart_templates');
-- That gives it the common constraints, the deferred self references, the EXCLUDE against overlapping versions, the
-- index (code, valid_from), SELECT only for app_api and app_worker, RLS with a read-only policy, the trigger that lets a
-- row change only valid_to and superseded_by_id (once each, from empty) and the audit trigger. The CI checks are
-- check:roles, check:reference (the tables against packages/db/reference/*.json) and check:reference-migrations.

-- btree_gist gives the gist operator class for `code WITH =` in the EXCLUDE (ADR-006 §2). Where it is already installed
-- (Supabase puts extensions in schema `extensions`) nothing happens; else it goes into a schema of its own, owned by
-- app_owner, because public has no CREATE right for app_owner and app takes no objects that are not ours.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_extension WHERE extname = 'btree_gist') THEN
    CREATE SCHEMA IF NOT EXISTS app_extensions;
    REVOKE ALL ON SCHEMA app_extensions FROM PUBLIC;
    CREATE EXTENSION btree_gist WITH SCHEMA app_extensions;
  END IF;
END
$$;
--> statement-breakpoint
-- A reference row is never deleted or truncated, and an UPDATE may only set valid_to or superseded_by_id from empty to a
-- value, once each (ADR-006 §2: "Всичко друго е грешка, и за миграциите"). It holds for app_owner too: a trigger, not a
-- grant, so the role of the migrations cannot get around it.
CREATE FUNCTION app.reference_row_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'app.%: a reference table is never truncated (ADR-006 §2)', TG_TABLE_NAME
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'app.% %: a reference row is never deleted; a new value is a new version (ADR-006 §2)', TG_TABLE_NAME, OLD.id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (pg_catalog.to_jsonb(NEW) - 'valid_to' - 'superseded_by_id') IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - 'valid_to' - 'superseded_by_id') THEN
    RAISE EXCEPTION 'app.% %: a reference row changes only valid_to and superseded_by_id; a new value is a new version (ADR-006 §2)', TG_TABLE_NAME, OLD.id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.valid_to IS NOT NULL AND NEW.valid_to IS DISTINCT FROM OLD.valid_to THEN
    RAISE EXCEPTION 'app.% %: valid_to is already %, it is set only once (ADR-006 §2)', TG_TABLE_NAME, OLD.id, OLD.valid_to
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.superseded_by_id IS NOT NULL AND NEW.superseded_by_id IS DISTINCT FROM OLD.superseded_by_id THEN
    RAISE EXCEPTION 'app.% %: superseded_by_id is already %, it is set only once (ADR-006 §2)', TG_TABLE_NAME, OLD.id, OLD.superseded_by_id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
-- Sets up app.<table_name> as a reference table; see the top of this file.
CREATE PROCEDURE app.make_reference_table(table_name text)
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  t text := pg_catalog.format('app.%I', table_name);
BEGIN
  -- The common constraints (ADR-006 §2).
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (version >= 1)', t, table_name || '_version_check');
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (valid_to IS NULL OR valid_to >= valid_from)', t, table_name || '_valid_to_check');
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (pg_catalog.btrim(source) <> %L)', t, table_name || '_source_check', '');
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (supersedes_id <> id AND superseded_by_id <> id)', t, table_name || '_not_self_check');
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I UNIQUE (code, version)', t, table_name || '_code_version_key');
  -- A correction may be written before or after the row it corrects gets superseded_by_id, in the same migration.
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (supersedes_id) REFERENCES %s (id) DEFERRABLE INITIALLY DEFERRED', t, table_name || '_supersedes_id_fk', t);
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (superseded_by_id) REFERENCES %s (id) DEFERRABLE INITIALLY DEFERRED', t, table_name || '_superseded_by_id_fk', t);
  -- Two versions of one code in force on one day are refused; a corrected version (superseded_by_id set) does not take
  -- part. Deferred to the end of the transaction, because the correction goes in before the old row is superseded.
  EXECUTE pg_catalog.format(
    'ALTER TABLE %s ADD CONSTRAINT %I EXCLUDE USING gist (code WITH =, pg_catalog.daterange(valid_from, valid_to, %L) WITH &&) WHERE (superseded_by_id IS NULL) DEFERRABLE INITIALLY DEFERRED',
    t, table_name || '_no_overlap', '[]'
  );
  -- ADR-006 "Последици": the version is chosen by date with an index (code, valid_from).
  EXECUTE pg_catalog.format('CREATE INDEX %I ON %s (code, valid_from)', table_name || '_code_valid_from_idx', t);

  -- Read only for app_api and app_worker; nothing for anyone else (ADR-006 §2, ADR-003 §2). Only migrations write.
  EXECUTE pg_catalog.format('REVOKE ALL ON %s FROM PUBLIC', t);
  EXECUTE pg_catalog.format('REVOKE ALL ON %s FROM app_api, app_worker', t);
  EXECUTE pg_catalog.format('GRANT SELECT ON %s TO app_api, app_worker', t);
  EXECUTE pg_catalog.format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
  EXECUTE pg_catalog.format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
  -- The rows are shared by every company: the policy reads all of them and allows nothing else (ADR-003 §2).
  EXECUTE pg_catalog.format('CREATE POLICY %I ON %s FOR SELECT TO app_api, app_worker USING (true)', table_name || '_read', t);

  EXECUTE pg_catalog.format('CREATE TRIGGER reference_row_guard BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION app.reference_row_guard()', t);
  EXECUTE pg_catalog.format('CREATE TRIGGER reference_no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION app.reference_row_guard()', t);
  EXECUTE pg_catalog.format('CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION app.audit_row()', t);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.reference_row_guard() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON PROCEDURE app.make_reference_table(text) FROM PUBLIC;
--> statement-breakpoint
-- The reference tables of module periods (ADR-011): the legal deadlines and the non-working days.
CALL app.make_reference_table('deadline_rules');
--> statement-breakpoint
CALL app.make_reference_table('holidays');
