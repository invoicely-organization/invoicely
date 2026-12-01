-- The move of a company into another workspace and the operations (INV-87; ADR-004 S12; ADR-003 §2, §3, §19): the
-- foreign key, the grants, RLS and the audit triggers of the tables of 0017, the steps of the move that the policies of
-- 0008 and 0010 do not allow, the guard of companies.workspace_id and the reads across the two workspaces. Runs as
-- app_owner.

-- operations.company_id points to the company (the table of module companies; the schema of common/jobs does not import
-- it, so the key is here).
ALTER TABLE app.operations ADD CONSTRAINT operations_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint

-- The open workspaces of the user with an email, for a user who is a member of a workspace himself: the request to move
-- a company names a member of the other workspace by his email (INV-87 К2), and the policies of users and
-- workspace_members show nobody outside one's own workspaces. SECURITY DEFINER of app_owner (BYPASSRLS), as
-- app.member_workspace_ids. The earliest membership first. Without app.user_id or without a workspace: none.
CREATE FUNCTION app.open_workspace_ids_of_email(member_email text) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.workspace_id
    FROM app.workspace_members AS m
    JOIN app.users AS u ON u.id = m.user_id
    JOIN app.workspaces AS w ON w.id = m.workspace_id
   WHERE pg_catalog.lower(u.email) = pg_catalog.lower(pg_catalog.btrim(member_email))
     AND w.closed_at IS NULL
     AND EXISTS (SELECT 1 FROM app.member_workspace_ids())
   ORDER BY m.created_at, m.workspace_id
$$;
--> statement-breakpoint
-- The requests into or out of the workspaces of the user, with the name of the company and of the workspace it moves
-- from: a member of the other workspace has no access to the company yet, so the policies of companies and workspaces
-- show him neither name (INV-87 К4, К17). SECURITY DEFINER of app_owner. Without app.user_id: none.
CREATE FUNCTION app.company_transfer_views()
RETURNS TABLE (
  id uuid, company_id uuid, company_name text, from_workspace_id uuid, from_workspace_name text, to_workspace_id uuid,
  to_email text, status text, requested_at timestamptz, version integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT t.id, t.company_id, c.name, t.from_workspace_id, w.name, t.to_workspace_id, t.to_email, t.status,
         t.requested_at, t.version
    FROM app.company_transfers AS t
    JOIN app.companies AS c ON c.id = t.company_id
    JOIN app.workspaces AS w ON w.id = t.from_workspace_id
   WHERE t.from_workspace_id IN (SELECT app.member_workspace_ids())
      OR t.to_workspace_id IN (SELECT app.member_workspace_ids())
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.open_workspace_ids_of_email(text) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.company_transfer_views() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.open_workspace_ids_of_email(text) TO app_api;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.company_transfer_views() TO app_api;
--> statement-breakpoint

-- Grants (ADR-003 §2): a request is never deleted (the history of the moves); of a row only the answer changes, so the
-- company, the two workspaces, the email and who asked when stay as they were written. Only the api works with them.
GRANT SELECT, INSERT ON app.company_transfers TO app_api;
--> statement-breakpoint
GRANT UPDATE (status, accepted_by, accepted_at, updated_by, updated_at, version) ON app.company_transfers TO app_api;
--> statement-breakpoint
-- The operations are only read here (INV-87 К10); the routes that make them grant the writes with their tasks.
GRANT SELECT ON app.operations TO app_api, app_worker;
--> statement-breakpoint
ALTER TABLE app.company_transfers ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.company_transfers FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.operations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.operations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- company_transfers. The members of both workspaces see a request (ADR-004 S12).
CREATE POLICY company_transfers_select ON app.company_transfers FOR SELECT TO app_api
  USING (
    from_workspace_id IN (SELECT app.member_workspace_ids())
    OR to_workspace_id IN (SELECT app.member_workspace_ids())
  );
--> statement-breakpoint
-- A member with an access to the company asks, as himself, from the workspace the company is in (ADR-004 "Роли": every
-- member; INV-87 К9).
CREATE POLICY company_transfers_insert ON app.company_transfers FOR INSERT TO app_api
  WITH CHECK (
    created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND requested_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND status = 'pending'
    AND accepted_by IS NULL
    AND from_workspace_id IN (SELECT app.member_workspace_ids())
    AND from_workspace_id = app.company_workspace_id(company_id)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
-- A member of the workspace of the company cancels its pending request (INV-87 К8).
CREATE POLICY company_transfers_cancel ON app.company_transfers FOR UPDATE TO app_api
  USING (from_workspace_id IN (SELECT app.member_workspace_ids()) AND status = 'pending')
  WITH CHECK (
    from_workspace_id IN (SELECT app.member_workspace_ids())
    AND status = 'cancelled'
    AND updated_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
  );
--> statement-breakpoint
-- A member of the other workspace accepts it, as himself, or declines it (INV-87 К5, К7).
CREATE POLICY company_transfers_answer ON app.company_transfers FOR UPDATE TO app_api
  USING (to_workspace_id IN (SELECT app.member_workspace_ids()) AND status = 'pending')
  WITH CHECK (
    to_workspace_id IN (SELECT app.member_workspace_ids())
    AND updated_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND (
      status = 'declined'
      OR (status = 'accepted' AND accepted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid))
    )
  );
--> statement-breakpoint

-- company_access. The one who accepts gives an accountant access to every member of his workspace while the company is
-- still in the workspace it moves from, in the transaction of the move (ADR-004 S12 т. 3); after the move the policies
-- of 0008 and 0010 take away the accesses of the old workspace. An accepted request of an earlier move does not do it
-- again: the company is no longer in that request's old workspace.
CREATE POLICY company_access_insert_transfer ON app.company_access FOR INSERT TO app_api
  WITH CHECK (
    created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND granted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND role = 'accountant'
    AND (company_id, user_id) IN (
      SELECT t.company_id, m.user_id
        FROM app.company_transfers AS t
        JOIN app.workspace_members AS m ON m.workspace_id = t.to_workspace_id
       WHERE t.status = 'accepted'
         AND t.accepted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
         AND t.to_workspace_id IN (SELECT app.member_workspace_ids())
         AND t.from_workspace_id = app.company_workspace_id(t.company_id)
    )
  );
--> statement-breakpoint

-- companies.workspace_id changes only by an accepted request, from its old workspace to its new one, accepted by the
-- user of the transaction (ADR-004 S12: the move is the only way a company changes its workspace). The policy of
-- companies_update checks the access, not the column. SECURITY DEFINER of app_owner: it reads the request whoever acts.
CREATE FUNCTION app.companies_workspace_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id AND NOT EXISTS (
    SELECT 1 FROM app.company_transfers AS t
     WHERE t.company_id = NEW.id
       AND t.from_workspace_id = OLD.workspace_id
       AND t.to_workspace_id = NEW.workspace_id
       AND t.status = 'accepted'
       AND t.accepted_by = nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid
  ) THEN
    RAISE EXCEPTION 'app.companies: a company changes its workspace only by an accepted transfer'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.companies_workspace_guard() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER workspace_guard BEFORE UPDATE OF workspace_id ON app.companies
  FOR EACH ROW EXECUTE FUNCTION app.companies_workspace_guard();
--> statement-breakpoint

-- operations. A user reads the operations of one company (app.company_id), only with an active access to it, as the
-- findings (0016); the worker and a transaction of the system read those of the company of their job.
CREATE POLICY operations_select ON app.operations FOR SELECT TO app_api
  USING (
    company_id IN (SELECT app.accessible_company_ids())
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY operations_worker ON app.operations FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY operations_system ON app.operations FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint

-- The audit (ADR-003 §19): who, when and what, for every change of a request (INV-87 К13) and of an operation.
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.company_transfers
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.operations
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
