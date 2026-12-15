-- An invitation for chosen companies, and the reads of a workspace as the access rule says (ADR-0002, ADR-0005): a
-- member with all companies reads every member, invitation and access of his workspace; another member reads only
-- his own member row, his companies, their accesses and the people with an access to them; the invitee reads nothing
-- of the workspace before he accepts, except his own open invitation and the companies it reaches.
--
-- An open invitation without all companies had no companies until now and granted nothing: it is cancelled, so the
-- new rule of the scope holds for every invitation that can still change (the cancelled and accepted ones of before
-- keep their row as it was, hence NOT VALID).
UPDATE app.invitations
   SET cancelled_at = now(), updated_at = now(), version = version + 1
 WHERE NOT all_companies AND accepted_at IS NULL AND cancelled_at IS NULL;
--> statement-breakpoint
ALTER TABLE "app"."invitations" ADD COLUMN "company_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."invitations" ADD CONSTRAINT "invitations_scope_check" CHECK (("all_companies" and cardinality("company_ids") = 0)
        or (not "all_companies" and cardinality("company_ids") > 0)) NOT VALID;
--> statement-breakpoint
-- The invitation of a token hash for its acceptance, now with its companies.
DROP FUNCTION app.invitation_by_token_hash(text);
--> statement-breakpoint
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
-- The companies of a workspace only for a member with all companies (the invitee gets his through
-- app.invitation_company_ids).
CREATE OR REPLACE FUNCTION app.workspace_company_ids(workspace uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id FROM app.companies AS c
  WHERE c.workspace_id = workspace
    AND workspace IN (SELECT app.managed_workspace_ids())
$$;
--> statement-breakpoint
-- invitations. Only a member with all companies reads the invitations of his workspace; the invitee reads his own
-- open ones and those he accepted. The companies of a new invitation are of its workspace.
ALTER POLICY invitations_select ON app.invitations
  USING (
    workspace_id IN (SELECT app.managed_workspace_ids())
    OR id IN (SELECT i.id FROM app.open_invitations_of_current_user() AS i)
    OR accepted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
  );
--> statement-breakpoint
ALTER POLICY invitations_insert ON app.invitations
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
-- workspace_members. Only a member with all companies reads the members of his workspace; every member reads his own
-- row.
ALTER POLICY workspace_members_select ON app.workspace_members
  USING (
    workspace_id IN (SELECT app.managed_workspace_ids())
    OR user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
  );
--> statement-breakpoint
-- company_access. Only the accesses of the companies the user has an access to (company_access_select); the
-- accesses of every company of a workspace he is a member of are no longer read.
DROP POLICY company_access_select_member ON app.company_access;
--> statement-breakpoint
-- The invitee gets, as granted by the one who invited him, an access to each company his open invitation reaches.
DROP POLICY company_access_insert_invitee ON app.company_access;
--> statement-breakpoint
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
