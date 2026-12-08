-- The number sequences of a company and the numbers they know (INV-162): the foreign key to the company, the grants,
-- RLS, the audit trigger and the trigger that keeps an issued number of the two tables of 0028 (ADR-003 §2, §8, §19;
-- ADR-009 §1, §5; ADR-011: owned by invoicing). Runs as app_owner.

-- Every sequence belongs to a company (ADR-009 §1); its numbers point to it by (company_id, id), 0028.
ALTER TABLE app.number_sequences ADD CONSTRAINT number_sequences_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint

-- Grants (ADR-003 §2). A sequence is made and its counter raised, never deleted. A number is added and never deleted
-- (ADR-009 §5): app_api has no DELETE on issued_numbers, and no UPDATE until the task that voids a document needs it.
-- The worker reads them (the PDF of an issued document).
GRANT SELECT, INSERT, UPDATE ON app.number_sequences TO app_api;
--> statement-breakpoint
GRANT SELECT, INSERT ON app.issued_numbers TO app_api;
--> statement-breakpoint
GRANT SELECT ON app.number_sequences, app.issued_numbers TO app_worker;
--> statement-breakpoint
ALTER TABLE app.number_sequences ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.number_sequences FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.issued_numbers ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.issued_numbers FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- app_api reads and writes the rows of one company only: the company of the transaction (app.company_id), and only with
-- an active access of app.user_id to it. Without the settings: no rows (ADR-003 §2; INV-162 К11).
CREATE POLICY number_sequences_company ON app.number_sequences FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY issued_numbers_company ON app.issued_numbers FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint

-- The worker works on one company per job (ADR-003 §2).
CREATE POLICY number_sequences_worker ON app.number_sequences FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY issued_numbers_worker ON app.issued_numbers FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint

-- A number is never deleted, whoever asks (ADR-009 §5: "тригер го отказва и за другите роли"; INV-162 К9): a number
-- that is gone could be issued a second time. Per statement, so it refuses also a role RLS shows no rows to.
CREATE FUNCTION app.issued_numbers_no_delete() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'app.issued_numbers: a number of a sequence is never deleted (ADR-009 §5)'
    USING ERRCODE = 'restrict_violation';
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.issued_numbers_no_delete() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER no_delete BEFORE DELETE ON app.issued_numbers
  FOR EACH STATEMENT EXECUTE FUNCTION app.issued_numbers_no_delete();
--> statement-breakpoint

-- Who set the start number of a sequence and who took or added a number, when, and which fields (INV-162 К11;
-- ADR-003 §19).
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.number_sequences
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.issued_numbers
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
