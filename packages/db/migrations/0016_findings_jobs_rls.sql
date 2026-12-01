-- Findings and the background jobs (INV-84): the foreign key, the grants, RLS and the audit trigger of findings (the
-- table of 0015), the schema of pg-boss, and the two functions the queues audit.partitions and jobs.cleanup call
-- (ADR-003 §2, §17, §18, §19; ADR-010; ADR-013 "В разработката: безплатният план на Render"). Runs as app_owner.

-- findings.company_id points to the company (the table of module companies; the schema of checks does not import it,
-- so the key is here).
ALTER TABLE app.findings ADD CONSTRAINT findings_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint

-- Grants (ADR-003 §2): a finding is never deleted (ADR-010 "Лог и затваряне"), so no DELETE.
GRANT SELECT, INSERT, UPDATE ON app.findings TO app_api, app_worker;
--> statement-breakpoint
ALTER TABLE app.findings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.findings FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- A user reads and dismisses the findings of one company (app.company_id), and only with an active access to it
-- (ADR-003 §2). A user never inserts a finding: only the checks do.
CREATE POLICY findings_select ON app.findings FOR SELECT TO app_api
  USING (
    company_id IN (SELECT app.accessible_company_ids())
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY findings_update ON app.findings FOR UPDATE TO app_api
  USING (
    company_id IN (SELECT app.accessible_company_ids())
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  )
  WITH CHECK (
    company_id IN (SELECT app.accessible_company_ids())
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
-- The worker works on one company per job (ADR-003 §2).
CREATE POLICY findings_worker ON app.findings FOR ALL TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid))
  WITH CHECK (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint

-- While the background jobs run in the api process (the decision of 30.11.2026, ADR-013), the api takes them with its
-- own role, app_api. A job has no user, so the policies above show it nothing; these two give a transaction of the
-- system (app.actor_kind = 'system', set only by Database.withSystemCompanyTx) what the worker's policies give
-- app_worker: the one company of the job (app.company_id). Without both settings: no rows.
CREATE POLICY companies_system_select ON app.companies FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY findings_system ON app.findings FOR ALL TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  )
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint

CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.findings
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------------------------
-- pg-boss (ADR-003 §19: "Схемата pgboss е на pg-boss; управлява я библиотеката"). The schema is created here, because
-- only app_owner may create one; pg-boss creates and migrates its own tables in it at the start of the api, with the
-- role that sends and takes the jobs.
CREATE SCHEMA IF NOT EXISTS pgboss;
--> statement-breakpoint
REVOKE ALL ON SCHEMA pgboss FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE, CREATE ON SCHEMA pgboss TO app_api, app_worker;
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------------------------
-- jobs.cleanup (ADR-002 §6): deletes the idempotency keys older than `older_than` (7 days, ADR-003 §18) and returns
-- how many. SECURITY DEFINER of app_owner: the policy of the table shows a role only the keys of its own user, and
-- app_api and app_worker have no DELETE on it.
CREATE FUNCTION app.delete_idempotency_keys_before(older_than timestamptz) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  deleted integer;
BEGIN
  IF older_than IS NULL THEN
    RAISE EXCEPTION 'app.delete_idempotency_keys_before: older_than is required';
  END IF;
  DELETE FROM app.idempotency_keys AS k WHERE k.created_at < older_than;
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.delete_idempotency_keys_before(timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.delete_idempotency_keys_before(timestamptz) TO app_api, app_worker;
--> statement-breakpoint

-- audit.partitions (ADR-002 §6; ADR-003 §19): creates the monthly parts of audit_log that are missing, from the
-- current month to `months_ahead` months ahead, as 0001 made the first ones (by UTC months, ENABLE and FORCE RLS, the
-- insert policy), and returns how many it made. SECURITY DEFINER of audit_writer, the owner of audit_log: app_api and
-- app_worker have no right on the audit log. A part is never dropped here (Закон за счетоводството, чл. 12).
SET LOCAL ROLE audit_writer;
--> statement-breakpoint
CREATE FUNCTION app.audit_create_partitions(months_ahead integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  first_month date := pg_catalog.date_trunc('month', pg_catalog.now() AT TIME ZONE 'UTC')::date;
  month_start date;
  part text;
  created integer := 0;
BEGIN
  IF months_ahead IS NULL OR months_ahead < 0 OR months_ahead > 12 THEN
    RAISE EXCEPTION 'app.audit_create_partitions: months_ahead must be between 0 and 12';
  END IF;
  FOR i IN 0..months_ahead LOOP
    month_start := (first_month + pg_catalog.make_interval(months => i))::date;
    part := 'audit_log_' || pg_catalog.to_char(month_start, 'YYYY_MM');
    CONTINUE WHEN pg_catalog.to_regclass(pg_catalog.format('app.%I', part)) IS NOT NULL;
    EXECUTE pg_catalog.format(
      'CREATE TABLE app.%I PARTITION OF app.audit_log FOR VALUES FROM (%L) TO (%L)',
      part,
      pg_catalog.to_char(month_start, 'YYYY-MM-DD') || ' 00:00:00+00',
      pg_catalog.to_char((month_start + interval '1 month')::date, 'YYYY-MM-DD') || ' 00:00:00+00'
    );
    EXECUTE pg_catalog.format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', part);
    EXECUTE pg_catalog.format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', part);
    EXECUTE pg_catalog.format(
      'CREATE POLICY %I ON app.%I FOR INSERT TO audit_writer WITH CHECK (actor_user_id IS NOT DISTINCT FROM (SELECT nullif(current_setting(%L, true), %L)::uuid))',
      part || '_insert', part, 'app.user_id', ''
    );
    created := created + 1;
  END LOOP;
  RETURN created;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.audit_create_partitions(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.audit_create_partitions(integer) TO app_api, app_worker;
--> statement-breakpoint
RESET ROLE;
