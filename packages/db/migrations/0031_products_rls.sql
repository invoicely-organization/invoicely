-- The products of a company (INV-156): the foreign key to the company, the grants, RLS and the audit trigger of the
-- table of 0030 (ADR-003 §1, §2, §5, §19; ADR-011: owned by documents). Runs as app_owner.

-- Every product belongs to a company (ADR-003 §5).
ALTER TABLE app.products ADD CONSTRAINT products_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint

-- Grants (ADR-003 §2). A product is not deleted (no route; a product is stopped with is_active, INV-150), so app_api
-- has no DELETE. No job reads the products yet, so app_worker has no right on the table.
GRANT SELECT, INSERT, UPDATE ON app.products TO app_api;
--> statement-breakpoint
ALTER TABLE app.products ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.products FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- app_api reads and writes the rows of one company only: the company of the transaction (app.company_id), and only with
-- an active access of app.user_id to it. Without the settings: no rows (ADR-003 §2; INV-156 К11).
CREATE POLICY products_company ON app.products FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint

-- Who created and changed a product, when, and which fields (INV-156 К12; ADR-003 §19).
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.products
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
