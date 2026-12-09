-- The documents of a company and their lines (INV-219): the foreign keys to the tables of other modules, the grants,
-- RLS, the triggers that keep an issued document and the audit triggers of the tables of 0037 (ADR-003 §1, §2, §7, §19;
-- ADR-009 §2; ADR-011: owned by documents). Runs as app_owner.

-- Every document belongs to a company; its counterparty, its files, its bank account and the user who issued it
-- (ADR-003 §7).
ALTER TABLE app.documents ADD CONSTRAINT documents_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
ALTER TABLE app.documents ADD CONSTRAINT documents_counterparty_fk
  FOREIGN KEY (company_id, counterparty_id) REFERENCES app.counterparties (company_id, id);
--> statement-breakpoint
ALTER TABLE app.documents ADD CONSTRAINT documents_file_id_files_id_fk
  FOREIGN KEY (file_id) REFERENCES app.files (id);
--> statement-breakpoint
ALTER TABLE app.documents ADD CONSTRAINT documents_pdf_file_id_files_id_fk
  FOREIGN KEY (pdf_file_id) REFERENCES app.files (id);
--> statement-breakpoint
ALTER TABLE app.documents ADD CONSTRAINT documents_issued_by_users_id_fk
  FOREIGN KEY (issued_by) REFERENCES app.users (id);
--> statement-breakpoint
-- A bank account that is removed leaves the documents that named it: an issued one keeps the IBAN in its snapshot.
ALTER TABLE app.documents ADD CONSTRAINT documents_bank_account_id_bank_accounts_id_fk
  FOREIGN KEY (bank_account_id) REFERENCES app.bank_accounts (id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE app.document_lines ADD CONSTRAINT document_lines_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
ALTER TABLE app.document_lines ADD CONSTRAINT document_lines_vat_treatment_id_vat_treatments_id_fk
  FOREIGN KEY (vat_treatment_id) REFERENCES app.vat_treatments (id);
--> statement-breakpoint
-- A number of a sequence points to its document (ADR-009 §1); the column is of 0028.
ALTER TABLE app.issued_numbers ADD CONSTRAINT issued_numbers_document_fk
  FOREIGN KEY (company_id, document_id) REFERENCES app.documents (company_id, id);
--> statement-breakpoint

-- Grants (ADR-003 §2). A draft is changed and its lines are written again at every save, so app_api has all four on
-- the lines; no route deletes a document, so it has no DELETE on documents. The worker reads both (the PDF).
GRANT SELECT, INSERT, UPDATE ON app.documents TO app_api;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON app.document_lines TO app_api;
--> statement-breakpoint
GRANT SELECT ON app.documents, app.document_lines TO app_worker;
--> statement-breakpoint
ALTER TABLE app.documents ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.documents FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.document_lines ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.document_lines FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- app_api reads and writes the rows of one company only: the company of the transaction (app.company_id), and only with
-- an active access of app.user_id to it. Without the settings: no rows (ADR-003 §2; INV-219 К14).
CREATE POLICY documents_company ON app.documents FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY document_lines_company ON app.document_lines FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY documents_worker ON app.documents FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY document_lines_worker ON app.document_lines FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint

-- The job of the PDF (queue invoicing.pdf) runs in the api process, in a transaction of the system for one company
-- (Database.withSystemCompanyTx, as the policies of 0016): it reads the issued document and its lines, adds the file
-- and writes the file on the document. Without both settings: no rows.
CREATE POLICY documents_system_select ON app.documents FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY documents_system_update ON app.documents FOR UPDATE TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  )
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY document_lines_system_select ON app.document_lines FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY files_system_select ON app.files FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY files_system_insert ON app.files FOR INSERT TO app_api
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint

-- An issued document is not changed and not deleted, whoever asks (ADR-009 §2: "След „Издай“ се заключват номерът,
-- датите, snapshot-ите, редовете, тоталите и PDF-ът"; INV-219 К5). What still changes on it: its status (void, posted),
-- what is settled, its accounting month, the bank account that is removed, and its PDF, once, from none.
CREATE FUNCTION app.documents_keep_issued() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  free CONSTANT text[] := ARRAY['status', 'settled_doc_cents', 'accounting_period', 'accounting_period_note',
                                'bank_account_id', 'pdf_file_id', 'updated_at', 'version'];
BEGIN
  IF OLD.issued_at IS NULL THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'app.documents: an issued document is never deleted (ADR-009 §2)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF (pg_catalog.to_jsonb(NEW) - free) IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - free)
     OR (OLD.pdf_file_id IS NOT NULL AND NEW.pdf_file_id IS DISTINCT FROM OLD.pdf_file_id)
     OR (NEW.bank_account_id IS NOT NULL AND NEW.bank_account_id IS DISTINCT FROM OLD.bank_account_id) THEN
    RAISE EXCEPTION 'app.documents: an issued document is not changed (ADR-009 §2)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.documents_keep_issued() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER keep_issued BEFORE UPDATE OR DELETE ON app.documents
  FOR EACH ROW EXECUTE FUNCTION app.documents_keep_issued();
--> statement-breakpoint

-- The lines of an issued document are not added, changed or deleted. At „Издай“ the lines are written first and the
-- document is marked issued after them, in one transaction.
CREATE FUNCTION app.document_lines_keep_issued() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  line app.document_lines;
BEGIN
  line := coalesce(NEW, OLD);
  IF EXISTS (SELECT 1 FROM app.documents d WHERE d.id = line.document_id AND d.issued_at IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM app.documents d WHERE d.id = OLD.document_id AND d.issued_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'app.document_lines: the lines of an issued document are not changed (ADR-009 §2)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN line;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.document_lines_keep_issued() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER keep_issued BEFORE INSERT OR UPDATE OR DELETE ON app.document_lines
  FOR EACH ROW EXECUTE FUNCTION app.document_lines_keep_issued();
--> statement-breakpoint

-- Who made, changed and issued a document, when, and which fields (ADR-003 §19).
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.documents
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.document_lines
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
