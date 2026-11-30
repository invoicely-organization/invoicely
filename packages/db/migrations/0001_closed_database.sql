-- The closed database (INV-76): roles, grants, RLS and the audit log.
-- ADR-003 §2 (schema, roles, RLS), §19 (audit), ADR-013 "Затворен Supabase". Runs as app_owner (the migrations role).
--
-- Every later table in app follows the same pattern: ENABLE and FORCE RLS, policies that return no row without the
-- settings, explicit grants, the audit trigger (app.audit_row) and a line in packages/db/owners.ts.

-- Roles. app_owner and app_api exist on staging (30.11.2026, with passwords); a role is created only when it is missing,
-- and no password is ever set or changed here. app_worker gets LOGIN and its password with the worker (ADR-013).
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'app_api') THEN
    CREATE ROLE app_api NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'app_worker') THEN
    CREATE ROLE app_worker NOLOGIN NOBYPASSRLS;
  END IF;
  -- Nobody connects as audit_writer: it owns audit_log and the functions that write it.
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'audit_writer') THEN
    CREATE ROLE audit_writer NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;
--> statement-breakpoint
-- The migrations create the audit objects as audit_writer (SET ROLE), so app_owner is a member of it.
GRANT audit_writer TO app_owner;
--> statement-breakpoint
-- Functions are not executable by PUBLIC (that would include anon and authenticated); each one is granted by name.
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE audit_writer REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON SCHEMA app FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA app TO app_api, app_worker;
--> statement-breakpoint
-- audit_writer creates the monthly parts of audit_log in app, so it may create in the schema.
GRANT USAGE, CREATE ON SCHEMA app TO audit_writer;
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------------------------
-- The audit log (ADR-003 §19), owned by audit_writer. app_api and app_worker have no right on it at all: they write it
-- only through the trigger and app.audit_event(...), which run with the rights of audit_writer.
SET LOCAL ROLE audit_writer;
--> statement-breakpoint
CREATE TABLE app.audit_log (
  id uuid NOT NULL,
  at timestamp with time zone NOT NULL,
  actor_kind text NOT NULL CONSTRAINT audit_log_actor_kind_check CHECK (actor_kind IN ('user', 'system', 'ai')),
  actor_user_id uuid,
  workspace_id uuid,
  company_id uuid,
  table_name text,
  row_id uuid,
  action text NOT NULL CONSTRAINT audit_log_action_check CHECK (action IN ('insert', 'update', 'delete', 'event')),
  changes jsonb,
  event_kind text,
  request_id text,
  CONSTRAINT audit_log_pkey PRIMARY KEY (id, at),
  CONSTRAINT audit_log_event_kind_check CHECK ((action = 'event') = (event_kind IS NOT NULL))
) PARTITION BY RANGE (at);
--> statement-breakpoint
-- ADR-003 §24: the history of a row, in every part.
CREATE INDEX audit_log_company_table_row_idx ON app.audit_log (company_id, table_name, row_id);
--> statement-breakpoint
-- One login row per session of Supabase Auth (app.audit_event('login', ...)).
CREATE INDEX audit_log_login_session_idx ON app.audit_log ((changes ->> 'session_id')) WHERE action = 'event' AND event_kind = 'login';
--> statement-breakpoint
ALTER TABLE app.audit_log ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.audit_log FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- A row is written only for the user of the transaction (app.user_id), or for none when no user is set. Nobody may
-- update or delete a row: there is no policy for it, and FORCE holds the owner to that too.
CREATE POLICY audit_log_insert ON app.audit_log FOR INSERT TO audit_writer
  WITH CHECK (actor_user_id IS NOT DISTINCT FROM (SELECT nullif(current_setting('app.user_id', true), '')::uuid));
--> statement-breakpoint
-- app.audit_event reads the login rows to write one per session.
CREATE POLICY audit_log_login_lookup ON app.audit_log FOR SELECT TO audit_writer
  USING (action = 'event' AND event_kind = 'login');
--> statement-breakpoint
-- The parts: the current month and 3 ahead, by UTC months (ADR-003 §19). Later parts come from the queue
-- audit.partitions (INV-84). A part is not dropped earlier than 10 years (Закон за счетоводството, чл. 12).
DO $$
DECLARE
  first_month date := date_trunc('month', now() AT TIME ZONE 'UTC')::date;
  month_start date;
  part text;
BEGIN
  FOR i IN 0..3 LOOP
    month_start := (first_month + make_interval(months => i))::date;
    part := 'audit_log_' || to_char(month_start, 'YYYY_MM');
    EXECUTE format(
      'CREATE TABLE app.%I PARTITION OF app.audit_log FOR VALUES FROM (%L) TO (%L)',
      part,
      to_char(month_start, 'YYYY-MM-DD') || ' 00:00:00+00',
      to_char((month_start + interval '1 month')::date, 'YYYY-MM-DD') || ' 00:00:00+00'
    );
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', part);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', part);
    EXECUTE format(
      'CREATE POLICY %I ON app.%I FOR INSERT TO audit_writer WITH CHECK (actor_user_id IS NOT DISTINCT FROM (SELECT nullif(current_setting(%L, true), %L)::uuid))',
      part || '_insert', part, 'app.user_id', ''
    );
  END LOOP;
END
$$;
--> statement-breakpoint
-- UUID v7 (ADR-003 §1) for the rows the database writes itself: 48 bits of Unix milliseconds, then random bits.
CREATE FUNCTION app.uuid_v7() RETURNS uuid
LANGUAGE sql VOLATILE SET search_path = '' AS $$
  SELECT encode(
    set_bit(set_bit(
      overlay(uuid_send(gen_random_uuid())
        PLACING substring(int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3)
        FROM 1 FOR 6),
      52, 1), 53, 1),
    'hex')::uuid
$$;
--> statement-breakpoint
-- The audit trigger of every table in app (ADR-003 §19). Who acted comes from the settings of the transaction
-- (app.user_id, app.actor_kind, app.request_id); changes is the new row on insert, only the changed fields on update
-- ({"role": ["accountant", "workspace_owner"]}) and the old row on delete. A field of an ЕГН (egn*) is written only as
-- "changed".
CREATE FUNCTION app.audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  new_row jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN pg_catalog.to_jsonb(NEW) END;
  old_row jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN pg_catalog.to_jsonb(OLD) END;
  row_data jsonb := coalesce(new_row, old_row);
  changed jsonb := '{}'::jsonb;
  field text;
  user_id uuid := nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    FOR field IN SELECT pg_catalog.jsonb_object_keys(new_row) LOOP
      IF new_row -> field IS DISTINCT FROM old_row -> field THEN
        changed := changed || pg_catalog.jsonb_build_object(
          field,
          CASE WHEN field LIKE 'egn%' THEN pg_catalog.to_jsonb('changed'::text)
               ELSE pg_catalog.jsonb_build_array(old_row -> field, new_row -> field) END
        );
      END IF;
    END LOOP;
    IF changed = '{}'::jsonb THEN
      RETURN NULL;
    END IF;
  ELSE
    SELECT coalesce(pg_catalog.jsonb_object_agg(e.key, CASE WHEN e.key LIKE 'egn%' THEN pg_catalog.to_jsonb('changed'::text) ELSE e.value END), '{}'::jsonb)
      INTO changed
      FROM pg_catalog.jsonb_each(row_data) AS e;
  END IF;

  INSERT INTO app.audit_log (id, at, actor_kind, actor_user_id, workspace_id, company_id, table_name, row_id, action, changes, request_id)
  VALUES (
    app.uuid_v7(),
    pg_catalog.clock_timestamp(),
    coalesce(nullif(pg_catalog.current_setting('app.actor_kind', true), ''), CASE WHEN user_id IS NULL THEN 'system' ELSE 'user' END),
    user_id,
    CASE
      WHEN TG_TABLE_NAME = 'workspaces' THEN (row_data ->> 'id')::uuid
      WHEN row_data ? 'workspace_id' THEN (row_data ->> 'workspace_id')::uuid
      ELSE nullif(pg_catalog.current_setting('app.workspace_id', true), '')::uuid
    END,
    CASE
      WHEN row_data ? 'company_id' THEN (row_data ->> 'company_id')::uuid
      ELSE nullif(pg_catalog.current_setting('app.company_id', true), '')::uuid
    END,
    TG_TABLE_NAME,
    (row_data ->> 'id')::uuid,
    pg_catalog.lower(TG_OP),
    changed,
    nullif(pg_catalog.current_setting('app.request_id', true), '')
  );
  RETURN NULL;
END
$$;
--> statement-breakpoint
-- An event without a row change (login, export, submission, lock, unlock with a reason; ADR-003 §19). For a login
-- with details.session_id it writes one row per session: following requests, a refreshed token and parallel first
-- requests of the same session return the row already written (the lock serialises them).
CREATE FUNCTION app.audit_event(kind text, details jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  session_key text := details ->> 'session_id';
  existing uuid;
  new_id uuid := app.uuid_v7();
  user_id uuid := nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid;
BEGIN
  IF kind IS NULL OR kind = '' THEN
    RAISE EXCEPTION 'app.audit_event: kind is required';
  END IF;
  IF kind = 'login' AND session_key IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app.audit_event:login:' || session_key, 0));
    SELECT a.id INTO existing
      FROM app.audit_log AS a
      WHERE a.action = 'event' AND a.event_kind = 'login' AND a.changes ->> 'session_id' = session_key
      LIMIT 1;
    IF existing IS NOT NULL THEN
      RETURN existing;
    END IF;
  END IF;

  INSERT INTO app.audit_log (id, at, actor_kind, actor_user_id, workspace_id, company_id, action, changes, event_kind, request_id)
  VALUES (
    new_id,
    pg_catalog.clock_timestamp(),
    coalesce(nullif(pg_catalog.current_setting('app.actor_kind', true), ''), CASE WHEN user_id IS NULL THEN 'system' ELSE 'user' END),
    user_id,
    nullif(pg_catalog.current_setting('app.workspace_id', true), '')::uuid,
    nullif(pg_catalog.current_setting('app.company_id', true), '')::uuid,
    'event',
    details,
    kind,
    nullif(pg_catalog.current_setting('app.request_id', true), '')
  );
  RETURN new_id;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.uuid_v7() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.audit_row() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.audit_event(text, jsonb) FROM PUBLIC;
--> statement-breakpoint
-- app_api and app_worker may only call app.audit_event; they have no right on audit_log.
GRANT EXECUTE ON FUNCTION app.audit_event(text, jsonb) TO app_api, app_worker;
--> statement-breakpoint
RESET ROLE;
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------------------------
-- The workspaces of the user of the transaction (app.user_id). SECURITY DEFINER of app_owner (BYPASSRLS), so that the
-- policies of workspace_members can ask it without asking themselves. Without app.user_id: no workspace.
CREATE FUNCTION app.member_workspace_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.workspace_id FROM app.workspace_members AS m
  WHERE m.user_id = nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.member_workspace_ids() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.member_workspace_ids() TO app_api, app_worker;
--> statement-breakpoint

-- users, workspaces, workspace_members (ADR-003 §3). DELETE only on workspace_members: a member is removed
-- (ADR-002 §9); users and workspaces are never deleted (a workspace is closed with closed_at). ADR-003 §1.
GRANT SELECT, INSERT, UPDATE ON app.users, app.workspaces, app.workspace_members TO app_api, app_worker;
--> statement-breakpoint
GRANT DELETE ON app.workspace_members TO app_api, app_worker;
--> statement-breakpoint
ALTER TABLE app.users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.users FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.workspaces ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.workspaces FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.workspace_members ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.workspace_members FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Policies: "no setting, no rows" (ADR-013 "Затворен Supabase" т. 4). The user sees himself and the members of his
-- workspaces; creating a workspace and its first member comes with the registration (INV-80, withWorkspaceTx).
CREATE POLICY users_select ON app.users FOR SELECT TO app_api, app_worker
  USING (
    id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    OR id IN (SELECT m.user_id FROM app.workspace_members AS m)
  );
--> statement-breakpoint
CREATE POLICY users_insert ON app.users FOR INSERT TO app_api, app_worker
  WITH CHECK (id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY users_update ON app.users FOR UPDATE TO app_api, app_worker
  USING (id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid))
  WITH CHECK (id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY workspaces_select ON app.workspaces FOR SELECT TO app_api, app_worker
  USING (id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE POLICY workspaces_update ON app.workspaces FOR UPDATE TO app_api, app_worker
  USING (id IN (SELECT app.member_workspace_ids()))
  WITH CHECK (id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE POLICY workspace_members_select ON app.workspace_members FOR SELECT TO app_api, app_worker
  USING (workspace_id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE POLICY workspace_members_insert ON app.workspace_members FOR INSERT TO app_api, app_worker
  WITH CHECK (workspace_id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE POLICY workspace_members_update ON app.workspace_members FOR UPDATE TO app_api, app_worker
  USING (workspace_id IN (SELECT app.member_workspace_ids()))
  WITH CHECK (workspace_id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE POLICY workspace_members_delete ON app.workspace_members FOR DELETE TO app_api, app_worker
  USING (workspace_id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.users
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.workspaces
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.workspace_members
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
