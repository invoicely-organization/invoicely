-- The registration creates the workspace (INV-80; ADR-004 "Регистрация и фирми" т. 1; ADR-002 §5 withWorkspaceTx).
-- In one transaction the api, as app_api with app.user_id of the new user, writes the user, a new workspace and the
-- user's membership with role workspace_owner. Until now app_api could add a member only to a workspace it is already a
-- member of, and could not create a workspace at all; these two policies allow exactly the first step and nothing more.

-- The workspaces the user of the transaction created that have no member yet: the one the registration has just
-- written. SECURITY DEFINER of app_owner (BYPASSRLS), as app.member_workspace_ids, so the policy of workspace_members
-- can ask it without asking the policies of workspaces. Without app.user_id: none.
CREATE FUNCTION app.new_own_workspace_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT w.id FROM app.workspaces AS w
  WHERE w.created_by = nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid
    AND NOT EXISTS (SELECT 1 FROM app.workspace_members AS m WHERE m.workspace_id = w.id)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.new_own_workspace_ids() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.new_own_workspace_ids() TO app_api, app_worker;
--> statement-breakpoint
-- A user creates a workspace only as himself, and only an open one.
CREATE POLICY workspaces_insert ON app.workspaces FOR INSERT TO app_api
  WITH CHECK (
    created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND closed_at IS NULL
  );
--> statement-breakpoint
-- The first member of a workspace the user has just created is the user himself, as its owner with all companies
-- (ADR-004 "Роли": the owner always has "всички фирми").
CREATE POLICY workspace_members_insert_owner ON app.workspace_members FOR INSERT TO app_api
  WITH CHECK (
    user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND role = 'workspace_owner'
    AND all_companies
    AND workspace_id IN (SELECT app.new_own_workspace_ids())
  );
