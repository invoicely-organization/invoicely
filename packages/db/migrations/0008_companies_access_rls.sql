-- Companies, the access to a company and the idempotency keys (INV-82): the foreign key, the grants, RLS and the audit
-- triggers of the tables of 0007 (ADR-003 §2, §3, §18, §19; ADR-004 "Достъпът е запис на ниво фирма"; ADR-013
-- "Затворен Supabase"). Runs as app_owner.

-- company_access.company_id points to the company (the table of module companies; the schema of workspaces does not
-- import it, so the key is here).
ALTER TABLE app.company_access ADD CONSTRAINT company_access_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint

-- The companies the user of the transaction (app.user_id) has an active access to. SECURITY DEFINER of app_owner
-- (BYPASSRLS), as app.member_workspace_ids, so the policies of companies and company_access ask it without asking
-- themselves. Without app.user_id: none.
CREATE FUNCTION app.accessible_company_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a.company_id FROM app.company_access AS a
  WHERE a.user_id = nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid
    AND a.revoked_at IS NULL
$$;
--> statement-breakpoint
-- The workspace of a company, for the policy that grants the access to a company just created (nobody sees it yet).
CREATE FUNCTION app.company_workspace_id(company uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.workspace_id FROM app.companies AS c WHERE c.id = company
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.accessible_company_ids() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.company_workspace_id(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.accessible_company_ids() TO app_api, app_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.company_workspace_id(uuid) TO app_api, app_worker;
--> statement-breakpoint

-- Grants (ADR-003 §2): no DELETE on a company or an access (an access is revoked with revoked_at; a company is not
-- deleted in M1); the idempotency keys are only read and written here (the cleanup comes with jobs.cleanup).
GRANT SELECT, INSERT, UPDATE ON app.companies, app.company_access TO app_api, app_worker;
--> statement-breakpoint
GRANT SELECT, INSERT ON app.idempotency_keys TO app_api, app_worker;
--> statement-breakpoint
ALTER TABLE app.companies ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.companies FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.company_access ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.company_access FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.idempotency_keys ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.idempotency_keys FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- companies. app_api sees a company only with an active access of app.user_id, and in a transaction of one company
-- (app.company_id set) only that company (ADR-003 §2); the dashboard reads without app.company_id (ADR-002 §5).
CREATE POLICY companies_select ON app.companies FOR SELECT TO app_api
  USING (
    id IN (SELECT app.accessible_company_ids())
    AND (
      (SELECT nullif(current_setting('app.company_id', true), '')) IS NULL
      OR id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    )
  );
--> statement-breakpoint
-- A member creates a company in his own workspace, as himself (ADR-004 "Регистрация и фирми" т. 3).
CREATE POLICY companies_insert ON app.companies FOR INSERT TO app_api
  WITH CHECK (
    created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND workspace_id IN (SELECT app.member_workspace_ids())
  );
--> statement-breakpoint
CREATE POLICY companies_update ON app.companies FOR UPDATE TO app_api
  USING (
    id IN (SELECT app.accessible_company_ids())
    AND id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  )
  WITH CHECK (
    id IN (SELECT app.accessible_company_ids())
    AND id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
-- The worker works on one company per job (ADR-003 §2).
CREATE POLICY companies_worker ON app.companies FOR ALL TO app_worker
  USING (id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid))
  WITH CHECK (id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint

-- company_access. A user sees the accesses of the companies he has access to.
CREATE POLICY company_access_select ON app.company_access FOR SELECT TO app_api
  USING (company_id IN (SELECT app.accessible_company_ids()));
--> statement-breakpoint
-- The access is granted by the user himself, to a member of the workspace of the company, in a workspace he is a member
-- of (ADR-004 "Регистрация и фирми" т. 3: the creator and every member with "всички фирми").
CREATE POLICY company_access_insert ON app.company_access FOR INSERT TO app_api
  WITH CHECK (
    created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND granted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND app.company_workspace_id(company_id) IN (SELECT app.member_workspace_ids())
    AND user_id IN (
      SELECT m.user_id FROM app.workspace_members AS m WHERE m.workspace_id = app.company_workspace_id(company_id)
    )
  );
--> statement-breakpoint
CREATE POLICY company_access_worker ON app.company_access FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint

-- idempotency_keys: only the keys of the user of the transaction (ADR-003 §18: UNIQUE (user_id, key)).
CREATE POLICY idempotency_keys_own ON app.idempotency_keys FOR ALL TO app_api, app_worker
  USING (user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid))
  WITH CHECK (user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid));
--> statement-breakpoint

CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.companies
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.company_access
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.idempotency_keys
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
