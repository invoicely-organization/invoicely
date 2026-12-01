-- The team of a workspace (INV-85; ADR-004 "Покани", "Роли", "Достъпът е запис на ниво фирма"; ADR-003 §2, §3):
-- the grants, RLS and the audit triggers of invitations and company_access, and the two steps of accepting an
-- invitation that the policies of 0001 do not allow: the invitee is not a member of the workspace yet.

-- The email of the user of the transaction (app.user_id), lower case. SECURITY DEFINER of app_owner (BYPASSRLS), so a
-- policy can ask it without asking the policies of users. Without app.user_id: null.
CREATE FUNCTION app.current_user_email() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT lower(u.email) FROM app.users AS u
  WHERE u.id = nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.current_user_email() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.current_user_email() TO app_api, app_worker;
--> statement-breakpoint
-- The open (not accepted, not cancelled) invitations for the email of the user of the transaction. The expiry is the
-- api's check: it has the clock (common/clock). SECURITY DEFINER of app_owner, as app.member_workspace_ids.
CREATE FUNCTION app.open_invitations_of_current_user() RETURNS SETOF app.invitations
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.* FROM app.invitations AS i
  WHERE lower(i.email) = app.current_user_email()
    AND i.accepted_at IS NULL
    AND i.cancelled_at IS NULL
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.open_invitations_of_current_user() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.open_invitations_of_current_user() TO app_api, app_worker;
--> statement-breakpoint
-- The invitation of a token hash, whoever asks: only the holder of the link knows the hash of its token, and the
-- answer says why the invitation cannot be accepted (used, cancelled, for another email; INV-85 К7, К8). The closed_at
-- of its workspace comes with it. Without a row: nothing.
CREATE FUNCTION app.invitation_by_token_hash(hash text)
RETURNS TABLE (
  id uuid, workspace_id uuid, email text, role text, all_companies boolean, company_id uuid, created_by uuid,
  expires_at timestamptz, accepted_at timestamptz, cancelled_at timestamptz, workspace_closed_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.id, i.workspace_id, i.email, i.role, i.all_companies, i.company_id, i.created_by, i.expires_at,
         i.accepted_at, i.cancelled_at, w.closed_at
    FROM app.invitations AS i JOIN app.workspaces AS w ON w.id = i.workspace_id
   WHERE i.token_hash = hash
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.invitation_by_token_hash(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.invitation_by_token_hash(text) TO app_api, app_worker;
--> statement-breakpoint

-- invitations and company_access: no DELETE (ADR-003 §1): an invitation is cancelled, an access is revoked.
GRANT SELECT, INSERT, UPDATE ON app.invitations, app.company_access TO app_api, app_worker;
--> statement-breakpoint
ALTER TABLE app.invitations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.invitations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.company_access ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.company_access FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- invitations: the members of the workspace see, make and cancel them; the invitee sees his open ones and marks one
-- as accepted.
CREATE POLICY invitations_select ON app.invitations FOR SELECT TO app_api, app_worker
  USING (
    workspace_id IN (SELECT app.member_workspace_ids())
    OR id IN (SELECT i.id FROM app.open_invitations_of_current_user() AS i)
    OR accepted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY invitations_insert ON app.invitations FOR INSERT TO app_api, app_worker
  WITH CHECK (
    workspace_id IN (SELECT app.member_workspace_ids())
    AND created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY invitations_update ON app.invitations FOR UPDATE TO app_api, app_worker
  USING (workspace_id IN (SELECT app.member_workspace_ids()))
  WITH CHECK (workspace_id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE POLICY invitations_update_invitee ON app.invitations FOR UPDATE TO app_api, app_worker
  USING (id IN (SELECT i.id FROM app.open_invitations_of_current_user() AS i))
  WITH CHECK (
    lower(email) = (SELECT app.current_user_email())
    AND accepted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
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

-- company_access: a user sees his own; the members of a workspace see and change those given through it (a new
-- member, a new company, a removal). The owner of a company gets his one access from his open invitation.
CREATE POLICY company_access_select ON app.company_access FOR SELECT TO app_api, app_worker
  USING (
    user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    OR workspace_id IN (SELECT app.member_workspace_ids())
  );
--> statement-breakpoint
-- TODO(INV-82): the table companies does not exist yet. With it, this policy and the foreign key must also require
-- that the company is in the workspace (companies.workspace_id = company_access.workspace_id), so a member cannot
-- give an access to a company of another workspace (ADR-004 "Достъпът е запис на ниво фирма").
CREATE POLICY company_access_insert ON app.company_access FOR INSERT TO app_api, app_worker
  WITH CHECK (workspace_id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE POLICY company_access_insert_owner ON app.company_access FOR INSERT TO app_api
  WITH CHECK (
    user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND role = 'company_owner'
    AND (workspace_id, company_id) IN (
      SELECT i.workspace_id, i.company_id FROM app.open_invitations_of_current_user() AS i WHERE i.role = 'company_owner'
    )
  );
--> statement-breakpoint
CREATE POLICY company_access_update ON app.company_access FOR UPDATE TO app_api, app_worker
  USING (workspace_id IN (SELECT app.member_workspace_ids()))
  WITH CHECK (workspace_id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint

-- The audit (ADR-003 §19): who, when and what, for every change of both tables (INV-85 К16).
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.invitations
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.company_access
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
