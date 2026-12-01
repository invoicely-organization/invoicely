-- The team of a workspace (INV-85; ADR-004 "Покани", "Роли", "Достъпът е запис на ниво фирма"; ADR-003 §2, §3): the
-- foreign key, the grants, RLS and the audit trigger of invitations (the table of 0009), and the steps of accepting an
-- invitation and of removing a member that the policies of 0001 and 0008 do not allow. Runs as app_owner.

-- invitations.company_id points to the company of an invitation for its owner (the table of module companies; the
-- schema of workspaces does not import it, so the key is here).
ALTER TABLE app.invitations ADD CONSTRAINT invitations_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint

-- The email of the user of the transaction (app.user_id), lower case. SECURITY DEFINER of app_owner (BYPASSRLS), so a
-- policy can ask it without asking the policies of users. Without app.user_id: null.
CREATE FUNCTION app.current_user_email() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT pg_catalog.lower(u.email) FROM app.users AS u
  WHERE u.id = nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid
$$;
--> statement-breakpoint
-- The open (not accepted, not cancelled) invitations for the email of the user of the transaction, of workspaces that
-- are not closed. The expiry is the api's check: it has the clock (common/clock). SECURITY DEFINER of app_owner, as
-- app.member_workspace_ids.
CREATE FUNCTION app.open_invitations_of_current_user() RETURNS SETOF app.invitations
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.* FROM app.invitations AS i JOIN app.workspaces AS w ON w.id = i.workspace_id
  WHERE pg_catalog.lower(i.email) = app.current_user_email()
    AND i.accepted_at IS NULL
    AND i.cancelled_at IS NULL
    AND w.closed_at IS NULL
$$;
--> statement-breakpoint
-- The invitation of a token hash, whoever asks: only the holder of the link knows the hash of its token, and the
-- answer says why the invitation cannot be accepted (used, cancelled, for another email; INV-85 К7, К8). The closed_at
-- of its workspace comes with it. Without a row: nothing.
CREATE FUNCTION app.invitation_by_token_hash(hash text)
RETURNS TABLE (
  id uuid, workspace_id uuid, email text, role text, company_id uuid, created_by uuid,
  expires_at timestamptz, accepted_at timestamptz, cancelled_at timestamptz, workspace_closed_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.id, i.workspace_id, i.email, i.role, i.company_id, i.created_by, i.expires_at,
         i.accepted_at, i.cancelled_at, w.closed_at
    FROM app.invitations AS i JOIN app.workspaces AS w ON w.id = i.workspace_id
   WHERE i.token_hash = hash
$$;
--> statement-breakpoint
-- The companies of a workspace, for its members only: a new member has no access to them yet, so the policy of
-- companies shows him none (ADR-004 "Покани": the invitation creates the accesses), and a workspace with a company
-- nobody has an access to is still not empty (ADR-004 "Регистрация и фирми" т. 5). Not a member: none.
CREATE FUNCTION app.workspace_company_ids(workspace uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id FROM app.companies AS c
  WHERE c.workspace_id = workspace
    AND workspace IN (SELECT app.member_workspace_ids())
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.current_user_email() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.open_invitations_of_current_user() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.invitation_by_token_hash(text) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.workspace_company_ids(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.current_user_email() TO app_api;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.open_invitations_of_current_user() TO app_api;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.invitation_by_token_hash(text) TO app_api;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.workspace_company_ids(uuid) TO app_api;
--> statement-breakpoint

-- invitations: only the api works with them. No DELETE (ADR-003 §1): an invitation is cancelled. Of a row only the
-- acceptance and the cancellation change: the email, the workspace, the role, the company and the hash of the token
-- stay as they were written.
GRANT SELECT, INSERT ON app.invitations TO app_api;
--> statement-breakpoint
GRANT UPDATE (accepted_at, accepted_by, cancelled_at, cancelled_by, updated_at, version) ON app.invitations TO app_api;
--> statement-breakpoint
ALTER TABLE app.invitations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.invitations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- The members of the workspace see its invitations; the invitee sees his open ones and those he accepted.
CREATE POLICY invitations_select ON app.invitations FOR SELECT TO app_api
  USING (
    workspace_id IN (SELECT app.member_workspace_ids())
    OR id IN (SELECT i.id FROM app.open_invitations_of_current_user() AS i)
    OR accepted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
  );
--> statement-breakpoint
-- A member invites into his own workspace, as himself; the company of an invitation for an owner is a company of that
-- workspace.
CREATE POLICY invitations_insert ON app.invitations FOR INSERT TO app_api
  WITH CHECK (
    workspace_id IN (SELECT app.member_workspace_ids())
    AND created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND accepted_at IS NULL
    AND cancelled_at IS NULL
    AND (company_id IS NULL OR app.company_workspace_id(company_id) = workspace_id)
  );
--> statement-breakpoint
-- A member cancels an invitation of his workspace; he cannot mark it as accepted.
CREATE POLICY invitations_update ON app.invitations FOR UPDATE TO app_api
  USING (workspace_id IN (SELECT app.member_workspace_ids()) AND accepted_at IS NULL)
  WITH CHECK (workspace_id IN (SELECT app.member_workspace_ids()) AND accepted_at IS NULL);
--> statement-breakpoint
-- The invitee marks his open invitation as accepted by himself.
CREATE POLICY invitations_update_invitee ON app.invitations FOR UPDATE TO app_api
  USING (id IN (SELECT i.id FROM app.open_invitations_of_current_user() AS i))
  WITH CHECK (
    lower(email) = (SELECT app.current_user_email())
    AND accepted_at IS NOT NULL
    AND accepted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND cancelled_at IS NULL
  );
--> statement-breakpoint

-- workspace_members: the invitee becomes an accountant with all companies of a workspace that has an open team
-- invitation for his email (ADR-004 "Покани"; v1: the rights of the one who invites).
CREATE POLICY workspace_members_insert_invitee ON app.workspace_members FOR INSERT TO app_api
  WITH CHECK (
    user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND role = 'accountant'
    AND all_companies
    AND workspace_id IN (SELECT i.workspace_id FROM app.open_invitations_of_current_user() AS i WHERE i.role = 'accountant')
  );
--> statement-breakpoint
-- The creator of a workspace is never removed (ADR-004 "Роли": every member removes another, except the creator); the
-- policy of 0001 let a member delete any row.
DROP POLICY workspace_members_delete ON app.workspace_members;
--> statement-breakpoint
CREATE POLICY workspace_members_delete ON app.workspace_members FOR DELETE TO app_api, app_worker
  USING (workspace_id IN (SELECT app.member_workspace_ids()) AND role <> 'workspace_owner');
--> statement-breakpoint

-- company_access. The members of the workspace of a company see every access to it and take one away (revoked_at): a
-- removed member loses his accesses (ADR-004 "Достъпът е запис на ниво фирма"). 0008 gave no policy for UPDATE, and its
-- grant was for every column: of an access only the revocation changes, so the user, the company and the role stay as
-- they were written, and a revoked access is never given back (a new one is a new row).
CREATE POLICY company_access_select_member ON app.company_access FOR SELECT TO app_api
  USING (app.company_workspace_id(company_id) IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
REVOKE UPDATE ON app.company_access FROM app_api, app_worker;
--> statement-breakpoint
GRANT UPDATE (revoked_at, updated_at, version) ON app.company_access TO app_api;
--> statement-breakpoint
CREATE POLICY company_access_update ON app.company_access FOR UPDATE TO app_api
  USING (app.company_workspace_id(company_id) IN (SELECT app.member_workspace_ids()) AND revoked_at IS NULL)
  WITH CHECK (app.company_workspace_id(company_id) IN (SELECT app.member_workspace_ids()) AND revoked_at IS NOT NULL);
--> statement-breakpoint
-- The invitee to the team gets, as granted by the one who invited him, an accountant access to a company of the
-- workspace of his open invitation; the owner of a company gets only the company_owner access to the one company of
-- his invitation (ADR-004 "Покани").
CREATE POLICY company_access_insert_invitee ON app.company_access FOR INSERT TO app_api
  WITH CHECK (
    user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND (
      (
        role = 'accountant'
        AND (app.company_workspace_id(company_id), granted_by) IN (
          SELECT i.workspace_id, i.created_by FROM app.open_invitations_of_current_user() AS i WHERE i.role = 'accountant'
        )
      )
      OR (
        role = 'company_owner'
        AND (company_id, granted_by) IN (
          SELECT i.company_id, i.created_by FROM app.open_invitations_of_current_user() AS i WHERE i.role = 'company_owner'
        )
      )
    )
  );
--> statement-breakpoint

-- The audit (ADR-003 §19): who, when and what, for every change of an invitation (INV-85 К16); the other tables of the
-- team have the trigger already.
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.invitations
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
