-- Access without roles (ADR-0002, ADR-0005). A member has only all_companies; an access to a company is yes or no; an
-- invitation is for all companies; a workspace is never closed. Writing the members, the invitations and the accesses,
-- renaming a workspace and creating a company need a member with all companies (app.managed_workspace_ids); the
-- exceptions are the user's own first membership of a workspace he has just created, and accepting his own invitation.
-- The decisions themselves are the access rule of the api (module workspaces, access-rule.ts); RLS says the same, so a
-- check forgotten in the api lets nothing through.
--
-- First what the old roles leave behind: an open invitation for the owner of one company is cancelled, and the owner
-- of a company, who had an access without being a member, becomes a member with only that company (below, once the
-- column role is gone). Then the policies that name the old columns go, drizzle-kit drops the columns, and the
-- functions and policies come back without them.
UPDATE app.invitations
   SET cancelled_at = now(), updated_at = now(), version = version + 1
 WHERE role = 'company_owner' AND accepted_at IS NULL AND cancelled_at IS NULL;
--> statement-breakpoint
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
DROP FUNCTION app.invitation_by_token_hash(text);
--> statement-breakpoint
ALTER TABLE "app"."company_access" DROP CONSTRAINT "company_access_role_check";--> statement-breakpoint
ALTER TABLE "app"."invitations" DROP CONSTRAINT "invitations_role_check";--> statement-breakpoint
ALTER TABLE "app"."invitations" DROP CONSTRAINT "invitations_company_check";--> statement-breakpoint
ALTER TABLE "app"."workspace_members" DROP CONSTRAINT "workspace_members_role_check";--> statement-breakpoint
ALTER TABLE "app"."company_access" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "app"."invitations" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "app"."invitations" DROP COLUMN "company_id";--> statement-breakpoint
ALTER TABLE "app"."workspace_members" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "app"."workspaces" DROP COLUMN "closed_at";
--> statement-breakpoint
-- Whoever has an active access to a company is a member of its workspace: the owner of a company becomes a member with
-- chosen companies, his accesses as they are.
INSERT INTO app.workspace_members (id, workspace_id, user_id, all_companies, created_at, created_by, updated_at)
SELECT app.uuid_v7(), o.workspace_id, o.user_id, false, now(), o.granted_by, now()
  FROM (
    SELECT DISTINCT ON (c.workspace_id, a.user_id) c.workspace_id, a.user_id, a.granted_by
      FROM app.company_access AS a JOIN app.companies AS c ON c.id = a.company_id
     WHERE a.revoked_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM app.workspace_members AS m WHERE m.workspace_id = c.workspace_id AND m.user_id = a.user_id
       )
     ORDER BY c.workspace_id, a.user_id, a.created_at
  ) AS o;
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
-- The open (not accepted, not cancelled) invitations for the email of the user of the transaction. The expiry is the
-- api's check: it has the clock (common/clock).
CREATE OR REPLACE FUNCTION app.open_invitations_of_current_user() RETURNS SETOF app.invitations
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.* FROM app.invitations AS i
  WHERE pg_catalog.lower(i.email) = app.current_user_email()
    AND i.accepted_at IS NULL
    AND i.cancelled_at IS NULL
$$;
--> statement-breakpoint
-- The invitation of a token hash, whoever asks: only the holder of the link knows the hash of its token, and the
-- answer says why the invitation cannot be accepted (used, cancelled, for another email). Without a row: nothing.
CREATE FUNCTION app.invitation_by_token_hash(hash text)
RETURNS TABLE (
  id uuid, workspace_id uuid, email text, all_companies boolean, created_by uuid,
  expires_at timestamptz, accepted_at timestamptz, cancelled_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.id, i.workspace_id, i.email, i.all_companies, i.created_by, i.expires_at, i.accepted_at, i.cancelled_at
    FROM app.invitations AS i
   WHERE i.token_hash = hash
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.invitation_by_token_hash(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.invitation_by_token_hash(text) TO app_api;
--> statement-breakpoint
-- The companies of a workspace: for a member with all companies, and for the invitee of an open invitation with all
-- companies, who needs them to get his accesses when he accepts (he is not a member yet, so the policy of companies
-- shows him none). Anyone else: none.
CREATE OR REPLACE FUNCTION app.workspace_company_ids(workspace uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id FROM app.companies AS c
  WHERE c.workspace_id = workspace
    AND (
      workspace IN (SELECT app.managed_workspace_ids())
      OR workspace IN (SELECT i.workspace_id FROM app.open_invitations_of_current_user() AS i WHERE i.all_companies)
    )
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
-- workspace_members. Only a member with all companies adds, changes and removes members.
ALTER POLICY workspace_members_insert ON app.workspace_members
  WITH CHECK (workspace_id IN (SELECT app.managed_workspace_ids()));
--> statement-breakpoint
ALTER POLICY workspace_members_update ON app.workspace_members
  USING (workspace_id IN (SELECT app.managed_workspace_ids()))
  WITH CHECK (workspace_id IN (SELECT app.managed_workspace_ids()));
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
-- invitations. Only a member with all companies invites, as himself, and cancels; nobody marks another's invitation as
-- accepted (invitations_update_invitee stays: the invitee accepts his own).
CREATE POLICY invitations_insert ON app.invitations FOR INSERT TO app_api
  WITH CHECK (
    workspace_id IN (SELECT app.managed_workspace_ids())
    AND created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND accepted_at IS NULL
    AND cancelled_at IS NULL
  );
--> statement-breakpoint
ALTER POLICY invitations_update ON app.invitations
  USING (workspace_id IN (SELECT app.managed_workspace_ids()) AND accepted_at IS NULL)
  WITH CHECK (workspace_id IN (SELECT app.managed_workspace_ids()) AND accepted_at IS NULL);
--> statement-breakpoint
-- company_access. Only a member with all companies grants an access, as himself, to a member of the workspace of the
-- company, and takes one away.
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
  USING (app.company_workspace_id(company_id) IN (SELECT app.managed_workspace_ids()) AND revoked_at IS NULL)
  WITH CHECK (app.company_workspace_id(company_id) IN (SELECT app.managed_workspace_ids()) AND revoked_at IS NOT NULL);
--> statement-breakpoint
-- The invitee with all companies gets, as granted by the one who invited him, an access to a company of the workspace
-- of his open invitation.
CREATE POLICY company_access_insert_invitee ON app.company_access FOR INSERT TO app_api
  WITH CHECK (
    user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND (app.company_workspace_id(company_id), granted_by) IN (
      SELECT i.workspace_id, i.created_by FROM app.open_invitations_of_current_user() AS i WHERE i.all_companies
    )
  );
--> statement-breakpoint
-- companies. Only a member with all companies creates a company in the workspace, as himself.
ALTER POLICY companies_insert ON app.companies
  WITH CHECK (
    created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND workspace_id IN (SELECT app.managed_workspace_ids())
  );
