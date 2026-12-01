-- The months, the fiscal years and the chart of accounts of a company (INV-83): the foreign keys, the grants, RLS and
-- the audit triggers of the tables of 0011, and chart_templates as a reference table (ADR-003 §2, §3, §9, §14, §18,
-- §19; ADR-005 §1; ADR-006 §2). Runs as app_owner.

-- The tables point to the company (the table of module companies; the schemas of periods and chart do not import it, so
-- the keys are here).
ALTER TABLE app.periods ADD CONSTRAINT periods_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
ALTER TABLE app.fiscal_years ADD CONSTRAINT fiscal_years_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
ALTER TABLE app.chart_accounts ADD CONSTRAINT chart_accounts_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
ALTER TABLE app.chart_accounts ADD CONSTRAINT chart_accounts_parent_id_chart_accounts_id_fk
  FOREIGN KEY (parent_id) REFERENCES app.chart_accounts (id);
--> statement-breakpoint

-- Grants (ADR-003 §2). The months and the fiscal year are made again when the start date changes, while the company has
-- no records (ADR-005 §1), so they may be deleted; an account is never deleted, it is archived (ADR-003 §9).
GRANT SELECT, INSERT, UPDATE, DELETE ON app.periods, app.fiscal_years TO app_api, app_worker;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON app.chart_accounts TO app_api, app_worker;
--> statement-breakpoint
ALTER TABLE app.periods ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.periods FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.fiscal_years ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.fiscal_years FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.chart_accounts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.chart_accounts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- app_api reads and writes the rows of one company only: the company of the transaction (app.company_id), and only
-- with an active access of app.user_id to it. Without the settings: no rows (ADR-003 §2).
CREATE POLICY periods_company ON app.periods FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY fiscal_years_company ON app.fiscal_years FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY chart_accounts_company ON app.chart_accounts FOR ALL TO app_api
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
CREATE POLICY periods_worker ON app.periods FOR ALL TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid))
  WITH CHECK (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY fiscal_years_worker ON app.fiscal_years FOR ALL TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid))
  WITH CHECK (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY chart_accounts_worker ON app.chart_accounts FOR ALL TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid))
  WITH CHECK (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint

CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.periods
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.fiscal_years
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.chart_accounts
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint

-- The reference table of module chart (ADR-011): the chart of accounts of БАЛАНС (ADR-006 §1).
CALL app.make_reference_table('chart_templates');
