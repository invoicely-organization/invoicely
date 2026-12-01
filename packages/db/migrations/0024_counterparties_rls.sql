-- The counterparties of a company (INV-143): the foreign key to the company, the order of the list, the grants, RLS and
-- the audit trigger of the three tables of 0023 (ADR-003 §1, §2, §5, §19; ADR-011: owned by counterparties). Runs as
-- app_owner.

-- Every counterparty belongs to a company (ADR-003 §5); its IBANs and checks point to it by (company_id, id), 0023.
ALTER TABLE app.counterparties ADD CONSTRAINT counterparties_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint

-- The order of the list (INV-143 К6): by name, the Cyrillic alphabet first, then the Latin one, as the rules of ICU for
-- Bulgarian give it (`compareCounterpartyNames` of packages/shared compares by the same locale). The index serves the
-- order and the cursor of the pages within one company; `q` is matched on the rows of that company.
CREATE COLLATION app.bg (provider = icu, locale = 'bg');
--> statement-breakpoint
CREATE INDEX counterparties_company_id_name_idx ON app.counterparties (company_id, (name COLLATE app.bg), id);
--> statement-breakpoint

-- Grants (ADR-003 §2). A counterparty is not deleted (no route; one used by a document stays, ADR-003 §1); the IBANs of
-- a counterparty are its current list, so a change deletes the ones taken out (INV-143 К8); a check in VIES is only
-- added and never changed or deleted, it is the evidence for the documents of the company (ADR-003 §5). The worker reads
-- them (the documents of M3).
GRANT SELECT, INSERT, UPDATE ON app.counterparties TO app_api;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON app.counterparty_ibans TO app_api;
--> statement-breakpoint
GRANT SELECT, INSERT ON app.vies_checks TO app_api;
--> statement-breakpoint
GRANT SELECT ON app.counterparties, app.counterparty_ibans, app.vies_checks TO app_worker;
--> statement-breakpoint
ALTER TABLE app.counterparties ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.counterparties FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.counterparty_ibans ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.counterparty_ibans FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.vies_checks ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.vies_checks FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- app_api reads and writes the rows of one company only: the company of the transaction (app.company_id), and only with
-- an active access of app.user_id to it. Without the settings: no rows (ADR-003 §2; INV-143 К12).
CREATE POLICY counterparties_company ON app.counterparties FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY counterparty_ibans_company ON app.counterparty_ibans FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY vies_checks_company ON app.vies_checks FOR ALL TO app_api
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
CREATE POLICY counterparties_worker ON app.counterparties FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY counterparty_ibans_worker ON app.counterparty_ibans FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY vies_checks_worker ON app.vies_checks FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint

-- Who created and changed a counterparty, its IBANs and its checks in VIES, when, and which fields (INV-143 К13;
-- ADR-003 §19).
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.counterparties
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.counterparty_ibans
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.vies_checks
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
