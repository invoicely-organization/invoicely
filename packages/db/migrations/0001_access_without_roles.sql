-- Access without roles (ADR-0002, ADR-0005). A member has only all_companies; an access to a company is yes or no; an
-- invitation is for all companies or for chosen ones (company_ids); a workspace is never closed. Writing the members,
-- the invitations and the accesses, renaming a workspace and creating a company need a member with all companies
-- (app.managed_workspace_ids); the exceptions are the user's own first membership of a workspace he has just created,
-- and accepting his own open invitation. A member with all companies reads every member, invitation and access of his
-- workspace; another member reads only his own member row, his companies, their accesses and the people with an access
-- to them; the invitee reads nothing of the workspace before he accepts, except his own open invitation and the
-- companies it reaches. The decisions themselves are the access rule of the api (module workspaces, access-rule.ts);
-- RLS says the same, so a check forgotten in the api lets nothing through.
--
-- The database is recreated and seeded again (README "Staging"), so nothing of the old roles is converted. First the
-- policies and the function that name the old columns go, drizzle-kit changes the columns, and the functions and
-- policies come back without them.
DROP POLICY workspaces_insert ON app.workspaces;
--> statement-breakpoint
DROP POLICY workspace_members_insert_owner ON app.workspace_members;
--> statement-breakpoint
DROP POLICY workspace_members_insert_invitee ON app.workspace_members;
--> statement-breakpoint
DROP POLICY workspace_members_delete ON app.workspace_members;
--> statement-breakpoint
DROP POLICY invitations_insert ON app.invitations;
--> statement-breakpoint
DROP POLICY company_access_insert_invitee ON app.company_access;
--> statement-breakpoint
-- A member reads only the accesses of the companies he has an access to (company_access_select), no longer those of
-- every company of his workspace.
DROP POLICY company_access_select_member ON app.company_access;
--> statement-breakpoint
DROP FUNCTION app.invitation_by_token_hash(text);
--> statement-breakpoint
ALTER TABLE "app"."company_access" DROP CONSTRAINT "company_access_role_check";--> statement-breakpoint
ALTER TABLE "app"."invitations" DROP CONSTRAINT "invitations_role_check";--> statement-breakpoint
ALTER TABLE "app"."invitations" DROP CONSTRAINT "invitations_company_check";--> statement-breakpoint
ALTER TABLE "app"."workspace_members" DROP CONSTRAINT "workspace_members_role_check";--> statement-breakpoint
ALTER TABLE "app"."invitations" ADD COLUMN "company_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."company_access" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "app"."invitations" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "app"."invitations" DROP COLUMN "company_id";--> statement-breakpoint
ALTER TABLE "app"."workspace_members" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "app"."workspaces" DROP COLUMN "closed_at";--> statement-breakpoint
ALTER TABLE "app"."invitations" ADD CONSTRAINT "invitations_scope_check" CHECK (("all_companies" and cardinality("company_ids") = 0)
        or (not "all_companies" and cardinality("company_ids") > 0));
--> statement-breakpoint
-- The workspaces the user of the transaction (app.user_id) manages: those he is a member of with all companies.
-- SECURITY DEFINER of app_owner (BYPASSRLS), as app.member_workspace_ids, so the policies of workspace_members can ask
-- it without asking themselves. Without app.user_id: none.
CREATE FUNCTION app.managed_workspace_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.workspace_id FROM app.workspace_members AS m
  WHERE m.user_id = nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid
    AND m.all_companies
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.managed_workspace_ids() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.managed_workspace_ids() TO app_api, app_worker;
--> statement-breakpoint
-- The open invitations for the email of the user of the transaction: not accepted, not cancelled and not expired, as
-- the access rule of the api accepts them.
CREATE OR REPLACE FUNCTION app.open_invitations_of_current_user() RETURNS SETOF app.invitations
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.* FROM app.invitations AS i
  WHERE pg_catalog.lower(i.email) = app.current_user_email()
    AND i.accepted_at IS NULL
    AND i.cancelled_at IS NULL
    AND i.expires_at > pg_catalog.now()
$$;
--> statement-breakpoint
-- The invitation of a token hash, whoever asks, with its companies: only the holder of the link knows the hash of its
-- token, and the answer says why the invitation cannot be accepted (used, cancelled, expired, for another email).
-- Without a row: nothing.
CREATE FUNCTION app.invitation_by_token_hash(hash text)
RETURNS TABLE (
  id uuid, workspace_id uuid, email text, all_companies boolean, company_ids uuid[], created_by uuid,
  expires_at timestamptz, accepted_at timestamptz, cancelled_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.id, i.workspace_id, i.email, i.all_companies, i.company_ids, i.created_by, i.expires_at, i.accepted_at,
         i.cancelled_at
    FROM app.invitations AS i
   WHERE i.token_hash = hash
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.invitation_by_token_hash(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.invitation_by_token_hash(text) TO app_api;
--> statement-breakpoint
-- The card of the link before the login, whoever asks with the hash of its token: who invites (his name), the name of
-- the workspace, the email of the invitation and the names of its companies. No other company, member or email.
CREATE FUNCTION app.invitation_card(hash text)
RETURNS TABLE (
  inviter_name text, workspace_name text, email text, all_companies boolean, company_names text[],
  expires_at timestamptz, accepted_at timestamptz, cancelled_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT u.full_name, w.name, i.email, i.all_companies,
         ARRAY(SELECT c.name FROM app.companies AS c WHERE c.workspace_id = i.workspace_id AND c.id = ANY (i.company_ids)),
         i.expires_at, i.accepted_at, i.cancelled_at
    FROM app.invitations AS i
    JOIN app.workspaces AS w ON w.id = i.workspace_id
    JOIN app.users AS u ON u.id = i.created_by
   WHERE i.token_hash = hash
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.invitation_card(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.invitation_card(text) TO app_api;
--> statement-breakpoint
-- The companies the open invitation `invitation` of the user of the transaction reaches: every company of its
-- workspace with all companies, else its chosen ones. Keyed on his own invitation, so before he accepts he learns
-- nothing of the workspace beyond what the invitation gives him. Another invitation: none.
CREATE FUNCTION app.invitation_company_ids(invitation uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id FROM app.open_invitations_of_current_user() AS i
    JOIN app.companies AS c ON c.workspace_id = i.workspace_id
   WHERE i.id = invitation
     AND (i.all_companies OR c.id = ANY (i.company_ids))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.invitation_company_ids(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.invitation_company_ids(uuid) TO app_api;
--> statement-breakpoint
-- The companies of a workspace, only for a member with all companies (the invitee gets his through
-- app.invitation_company_ids).
CREATE OR REPLACE FUNCTION app.workspace_company_ids(workspace uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id FROM app.companies AS c
  WHERE c.workspace_id = workspace
    AND workspace IN (SELECT app.managed_workspace_ids())
$$;
--> statement-breakpoint
-- workspaces. A user creates a workspace only as himself; only a member with all companies renames it.
CREATE POLICY workspaces_insert ON app.workspaces FOR INSERT TO app_api
  WITH CHECK (created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid));
--> statement-breakpoint
ALTER POLICY workspaces_update ON app.workspaces
  USING (id IN (SELECT app.managed_workspace_ids()))
  WITH CHECK (id IN (SELECT app.managed_workspace_ids()));
--> statement-breakpoint
-- workspace_members. Only a member with all companies reads the members of his workspace (every member reads his own
-- row), and adds, changes and removes members. A member row changes only in its „all companies“: the workspace and the
-- user of a member stay his.
ALTER POLICY workspace_members_select ON app.workspace_members
  USING (
    workspace_id IN (SELECT app.managed_workspace_ids())
    OR user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
  );
--> statement-breakpoint
ALTER POLICY workspace_members_insert ON app.workspace_members
  WITH CHECK (workspace_id IN (SELECT app.managed_workspace_ids()));
--> statement-breakpoint
ALTER POLICY workspace_members_update ON app.workspace_members
  USING (workspace_id IN (SELECT app.managed_workspace_ids()))
  WITH CHECK (workspace_id IN (SELECT app.managed_workspace_ids()));
--> statement-breakpoint
REVOKE UPDATE ON app.workspace_members FROM app_api, app_worker;
--> statement-breakpoint
GRANT UPDATE (all_companies, updated_at, version) ON app.workspace_members TO app_api;
--> statement-breakpoint
CREATE POLICY workspace_members_delete ON app.workspace_members FOR DELETE TO app_api, app_worker
  USING (workspace_id IN (SELECT app.managed_workspace_ids()));
--> statement-breakpoint
-- The first member of a workspace the user has just created is the user himself, with all companies.
CREATE POLICY workspace_members_insert_owner ON app.workspace_members FOR INSERT TO app_api
  WITH CHECK (
    user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND all_companies
    AND workspace_id IN (SELECT app.new_own_workspace_ids())
  );
--> statement-breakpoint
-- The invitee joins the workspace of his open invitation, with its all_companies.
CREATE POLICY workspace_members_insert_invitee ON app.workspace_members FOR INSERT TO app_api
  WITH CHECK (
    user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND (workspace_id, all_companies) IN (
      SELECT i.workspace_id, i.all_companies FROM app.open_invitations_of_current_user() AS i
    )
  );
--> statement-breakpoint
-- invitations. Only a member with all companies reads the invitations of his workspace, invites (as himself, for
-- companies of the workspace) and cancels; the invitee reads his own open ones and those he accepted, and marks his own
-- open one as accepted (invitations_update_invitee, through app.open_invitations_of_current_user).
ALTER POLICY invitations_select ON app.invitations
  USING (
    workspace_id IN (SELECT app.managed_workspace_ids())
    OR id IN (SELECT i.id FROM app.open_invitations_of_current_user() AS i)
    OR accepted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY invitations_insert ON app.invitations FOR INSERT TO app_api
  WITH CHECK (
    workspace_id IN (SELECT app.managed_workspace_ids())
    AND created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND accepted_at IS NULL
    AND cancelled_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.unnest(company_ids) AS c(id)
       WHERE app.company_workspace_id(c.id) IS DISTINCT FROM workspace_id
    )
  );
--> statement-breakpoint
ALTER POLICY invitations_update ON app.invitations
  USING (workspace_id IN (SELECT app.managed_workspace_ids()) AND accepted_at IS NULL)
  WITH CHECK (workspace_id IN (SELECT app.managed_workspace_ids()) AND accepted_at IS NULL);
--> statement-breakpoint
-- company_access. Only a member with all companies grants an access, as himself, to a member of the workspace of the
-- company, and takes one away from such a member; the access taken away stays as a row, revoked.
ALTER POLICY company_access_insert ON app.company_access
  WITH CHECK (
    created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND granted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND app.company_workspace_id(company_id) IN (SELECT app.managed_workspace_ids())
    AND user_id IN (
      SELECT m.user_id FROM app.workspace_members AS m WHERE m.workspace_id = app.company_workspace_id(company_id)
    )
  );
--> statement-breakpoint
ALTER POLICY company_access_update ON app.company_access
  USING (
    app.company_workspace_id(company_id) IN (SELECT app.managed_workspace_ids())
    AND user_id IN (
      SELECT m.user_id FROM app.workspace_members AS m WHERE m.workspace_id = app.company_workspace_id(company_id)
    )
    AND revoked_at IS NULL
  )
  WITH CHECK (app.company_workspace_id(company_id) IN (SELECT app.managed_workspace_ids()) AND revoked_at IS NOT NULL);
--> statement-breakpoint
-- The invitee gets, as granted by the one who invited him, an access to each company his open invitation reaches.
CREATE POLICY company_access_insert_invitee ON app.company_access FOR INSERT TO app_api
  WITH CHECK (
    user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM app.open_invitations_of_current_user() AS i
       WHERE i.created_by = granted_by
         AND company_id IN (SELECT app.invitation_company_ids(i.id))
    )
  );
--> statement-breakpoint
-- companies. Only a member with all companies creates a company in the workspace, as himself.
ALTER POLICY companies_insert ON app.companies
  WITH CHECK (
    created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND workspace_id IN (SELECT app.managed_workspace_ids())
  );
--> statement-breakpoint
-- users. The user reads himself; a member with all companies the members of his workspace; anyone the people with an
-- active access to a company he has an access to.
ALTER POLICY users_select ON app.users
  USING (
    id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    OR id IN (
      SELECT m.user_id FROM app.workspace_members AS m WHERE m.workspace_id IN (SELECT app.managed_workspace_ids())
    )
    OR id IN (
      SELECT a.user_id FROM app.company_access AS a
       WHERE a.revoked_at IS NULL AND a.company_id IN (SELECT app.accessible_company_ids())
    )
  );
