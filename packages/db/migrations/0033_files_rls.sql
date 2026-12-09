-- The files of a company (INV-125): the foreign key to the company, the grants, RLS and the audit trigger of the table
-- of 0032 (ADR-003 §1, §2, §6, §19; ADR-011: owned by files). Runs as app_owner.

-- Every file belongs to a company (ADR-003 §6).
ALTER TABLE app.files ADD CONSTRAINT files_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint

-- Grants (ADR-003 §2). A file is never changed and never deleted (INV-125 "Извън обхвата": the files of issued
-- documents are not deleted), so app_api may only read and add. No job reads the files yet, so app_worker has no right
-- on the table.
GRANT SELECT, INSERT ON app.files TO app_api;
--> statement-breakpoint
ALTER TABLE app.files ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.files FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- app_api reads and adds the rows of one company only: the company of the transaction (app.company_id), and only with
-- an active access of app.user_id to it. Without the settings: no rows (ADR-003 §2; INV-125 К6, К11).
CREATE POLICY files_company ON app.files FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint

-- Who stored a file, when and for which company (INV-125 К11; ADR-003 §19).
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.files
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
