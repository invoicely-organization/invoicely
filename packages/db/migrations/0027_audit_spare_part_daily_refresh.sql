-- INV-221. Two things for a server that sleeps (the free plan, ADR-013): the spare part of the audit log (ADR-003 §19)
-- and the read for the daily refresh of a workspace at its first login of the day (ADR-002 §6).

-- 1. The spare part of audit_log (DEFAULT). A row whose month has no part goes into it, so a write of the app never
-- fails for a missing part. The same protections as a monthly part (0001): owned by audit_writer, ENABLE and FORCE RLS,
-- the insert policy, no right for app_api and app_worker.
SET LOCAL ROLE audit_writer;
--> statement-breakpoint
-- The protections of a part of audit_log, the same for a monthly and for the spare one (as 0001 gave them): ENABLE and
-- FORCE RLS and the insert policy. Only audit.partitions and this migration call it; no role of the app may.
CREATE FUNCTION app.audit_protect_part(part text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  EXECUTE pg_catalog.format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', part);
  EXECUTE pg_catalog.format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', part);
  EXECUTE pg_catalog.format(
    'CREATE POLICY %I ON app.%I FOR INSERT TO audit_writer WITH CHECK (actor_user_id IS NOT DISTINCT FROM (SELECT nullif(current_setting(%L, true), %L)::uuid))',
    part || '_insert', part, 'app.user_id', ''
  );
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.audit_protect_part(text) FROM PUBLIC;
--> statement-breakpoint
CREATE TABLE app.audit_log_default PARTITION OF app.audit_log DEFAULT;
--> statement-breakpoint
SELECT app.audit_protect_part('audit_log_default');
--> statement-breakpoint

-- audit.partitions: as 0016 (the monthly parts from the current month to `months_ahead` months ahead), and the rows of
-- the spare part go to the parts of their months. Postgres refuses a new part while the spare one holds rows of its
-- month, so the spare part is taken off the table, a part is made for every month it holds, its rows are copied there
-- unchanged, and a new empty spare part is put back; all in the transaction of the call, with the table locked, so no
-- row is lost and a writer only waits. Returns how many monthly parts it made. A monthly part is never dropped (Закон
-- за счетоводството, чл. 12).
CREATE OR REPLACE FUNCTION app.audit_create_partitions(months_ahead integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  first_month date := pg_catalog.date_trunc('month', pg_catalog.now() AT TIME ZONE 'UTC')::date;
  month_start date;
  month_end date;
  part text;
  created integer := 0;
  spare_off boolean := false;
  held bigint := 0;
  moved bigint := 0;
  moved_now bigint;
BEGIN
  IF months_ahead IS NULL OR months_ahead < 0 OR months_ahead > 12 THEN
    RAISE EXCEPTION 'app.audit_create_partitions: months_ahead must be between 0 and 12';
  END IF;

  -- An empty spare part has no pages; one that ever got a row is taken off, emptied and replaced.
  IF pg_catalog.pg_relation_size('app.audit_log_default'::pg_catalog.regclass) > 0 THEN
    LOCK TABLE app.audit_log IN ACCESS EXCLUSIVE MODE;
    ALTER TABLE app.audit_log DETACH PARTITION app.audit_log_default;
    -- Off the table, its owner reads it (FORCE would hide its rows from audit_writer too).
    ALTER TABLE app.audit_log_default NO FORCE ROW LEVEL SECURITY;
    SELECT pg_catalog.count(*) INTO held FROM app.audit_log_default;
    spare_off := true;
  END IF;

  -- The months ahead and, with the spare part off, the months of its rows.
  FOR month_start IN
    SELECT m.month_start FROM (
      SELECT (first_month + pg_catalog.make_interval(months => i))::date AS month_start
        FROM pg_catalog.generate_series(0, months_ahead) AS i
      UNION
      SELECT pg_catalog.date_trunc('month', d.at AT TIME ZONE 'UTC')::date FROM app.audit_log_default AS d WHERE spare_off
    ) AS m ORDER BY m.month_start
  LOOP
    part := 'audit_log_' || pg_catalog.to_char(month_start, 'YYYY_MM');
    CONTINUE WHEN pg_catalog.to_regclass(pg_catalog.format('app.%I', part)) IS NOT NULL;
    month_end := (month_start + interval '1 month')::date;
    EXECUTE pg_catalog.format(
      'CREATE TABLE app.%I PARTITION OF app.audit_log FOR VALUES FROM (%L) TO (%L)',
      part,
      pg_catalog.to_char(month_start, 'YYYY-MM-DD') || ' 00:00:00+00',
      pg_catalog.to_char(month_end, 'YYYY-MM-DD') || ' 00:00:00+00'
    );
    IF spare_off THEN
      -- The rows go in before the policy of the part: it lets a writer add only rows of the user of its transaction.
      EXECUTE pg_catalog.format(
        'INSERT INTO app.%I SELECT * FROM app.audit_log_default AS d WHERE d.at >= %L::timestamptz AND d.at < %L::timestamptz',
        part,
        pg_catalog.to_char(month_start, 'YYYY-MM-DD') || ' 00:00:00+00',
        pg_catalog.to_char(month_end, 'YYYY-MM-DD') || ' 00:00:00+00'
      );
      GET DIAGNOSTICS moved_now = ROW_COUNT;
      moved := moved + moved_now;
    END IF;
    PERFORM app.audit_protect_part(part);
    created := created + 1;
  END LOOP;

  IF spare_off THEN
    IF moved IS DISTINCT FROM held THEN
      RAISE EXCEPTION 'app.audit_create_partitions: % rows in the spare part, % moved', held, moved;
    END IF;
    DROP TABLE app.audit_log_default;
    CREATE TABLE app.audit_log_default PARTITION OF app.audit_log DEFAULT;
    PERFORM app.audit_protect_part('audit_log_default');
  END IF;
  RETURN created;
END
$$;
--> statement-breakpoint
RESET ROLE;
--> statement-breakpoint

-- 2. The daily refresh (INV-221 т. 3), for a transaction of the system only, as app.company_ids_for_jobs() of 0022 (RLS
-- shows the system no company without app.company_id). Each function reads the table of one module (ADR-011).
-- Module companies: the ids of the companies of one workspace, and nothing else of them.
CREATE FUNCTION app.company_ids_for_jobs(p_workspace_id uuid) RETURNS SETOF uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF pg_catalog.current_setting('app.actor_kind', true) IS DISTINCT FROM 'system' THEN
    RAISE EXCEPTION 'app.company_ids_for_jobs: only for a transaction of the system';
  END IF;
  RETURN QUERY SELECT c.id FROM app.companies AS c WHERE c.workspace_id = p_workspace_id ORDER BY c.id;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.company_ids_for_jobs(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.company_ids_for_jobs(uuid) TO app_api, app_worker;
--> statement-breakpoint
-- Module tasks: which of `p_company_ids` were refreshed on `p_today` (a day in Sofia time), from company_states.
CREATE FUNCTION app.company_ids_refreshed_on(p_company_ids uuid[], p_today date) RETURNS SETOF uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF pg_catalog.current_setting('app.actor_kind', true) IS DISTINCT FROM 'system' THEN
    RAISE EXCEPTION 'app.company_ids_refreshed_on: only for a transaction of the system';
  END IF;
  RETURN QUERY
    SELECT s.company_id FROM app.company_states AS s
     WHERE s.company_id = ANY (p_company_ids) AND (s.refreshed_at AT TIME ZONE 'Europe/Sofia')::date = p_today;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.company_ids_refreshed_on(uuid[], date) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.company_ids_refreshed_on(uuid[], date) TO app_api, app_worker;
