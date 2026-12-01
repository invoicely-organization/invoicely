-- The bank accounts of a company (INV-92): the grants, RLS and the audit trigger of the table of 0015 (ADR-003 §2, §3,
-- §19; ADR-011: owned by companies). Runs as app_owner.

-- Grants (ADR-003 §2). An account is removed with its sub-account while no record uses it (INV-92 К10; M1 has no
-- records, the rule for a used one comes with M6). The worker only reads them (the bank import of M6).
GRANT SELECT, INSERT, UPDATE, DELETE ON app.bank_accounts TO app_api;
--> statement-breakpoint
GRANT SELECT ON app.bank_accounts TO app_worker;
--> statement-breakpoint
-- The sub-account of a removed bank account goes with it (INV-92 К10). ADR-003 §9: an account with entries is archived,
-- never deleted; the service of chart deletes only a sub-account of a bank account, which has no entries in M1.
GRANT DELETE ON app.chart_accounts TO app_api;
--> statement-breakpoint
-- The database itself lets app_api delete only a sub-account: an account of the template (503, 504, ...) has no parent
-- and is never deleted (ADR-003 §9). RESTRICTIVE: it holds on top of the policy chart_accounts_company of 0012.
CREATE POLICY chart_accounts_delete_subaccount ON app.chart_accounts AS RESTRICTIVE FOR DELETE TO app_api
  USING (parent_id IS NOT NULL);
--> statement-breakpoint
ALTER TABLE app.bank_accounts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.bank_accounts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- app_api reads and writes the rows of one company only: the company of the transaction (app.company_id), and only
-- with an active access of app.user_id to it. Without the settings: no rows (ADR-003 §2).
CREATE POLICY bank_accounts_company ON app.bank_accounts FOR ALL TO app_api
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
CREATE POLICY bank_accounts_worker ON app.bank_accounts FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint

-- Who added, changed and removed an account and which fields (INV-92 К16; ADR-003 §19).
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.bank_accounts
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
