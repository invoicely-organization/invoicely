-- The move of a company between workspaces is gone: its table, its functions and its policy on company_access. A company
-- now never changes its workspace, so the guard on companies.workspace_id refuses every change.
DROP POLICY company_access_insert_transfer ON app.company_access;
--> statement-breakpoint
DROP FUNCTION app.company_transfer_views();
--> statement-breakpoint
DROP FUNCTION app.open_workspace_ids_of_email(text);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.companies_workspace_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
    RAISE EXCEPTION 'app.companies: a company does not change its workspace'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TABLE "app"."company_transfers" CASCADE;
