-- The deadlines, the tasks, the state of a company and the writes of the long operations (INV-86): the foreign keys,
-- the grants, RLS and the audit triggers of the tables of 0021 (ADR-003 §2, §17, §19; ADR-010; ADR-011: deadlines,
-- tasks and company_states belong to module tasks), the writes of operations (common/jobs; the table, its reads, its key
-- and its audit are 0019 and 0020 of INV-87), the policies of the system for periods (the refresh makes the next month,
-- ADR-005 §1), and the companies of the night (tasks.nightly). Runs as app_owner.

-- The foreign keys to the tables of other modules (their schemas do not import each other, so the keys are here).
ALTER TABLE app.deadlines ADD CONSTRAINT deadlines_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
ALTER TABLE app.deadlines ADD CONSTRAINT deadlines_deadline_rule_id_deadline_rules_id_fk
  FOREIGN KEY (deadline_rule_id) REFERENCES app.deadline_rules (id);
--> statement-breakpoint
ALTER TABLE app.tasks ADD CONSTRAINT tasks_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
ALTER TABLE app.tasks ADD CONSTRAINT tasks_deadline_id_deadlines_id_fk
  FOREIGN KEY (deadline_id) REFERENCES app.deadlines (id);
--> statement-breakpoint
ALTER TABLE app.tasks ADD CONSTRAINT tasks_finding_id_findings_id_fk
  FOREIGN KEY (finding_id) REFERENCES app.findings (id);
--> statement-breakpoint
ALTER TABLE app.company_states ADD CONSTRAINT company_states_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint

-- Grants (ADR-003 §2): deadlines, tasks and operations are never deleted (a deadline that no longer applies is
-- `dropped`, a task is closed, ADR-010 "Лог и затваряне"; an operation ends); a company has one row of state, changed
-- in place. operations is read since 0020; here it is written.
GRANT SELECT, INSERT, UPDATE ON app.deadlines, app.tasks, app.company_states TO app_api, app_worker;
--> statement-breakpoint
GRANT INSERT, UPDATE ON app.operations TO app_api, app_worker;
--> statement-breakpoint
ALTER TABLE app.deadlines ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.deadlines FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.tasks ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.tasks FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.company_states ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.company_states FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- Three policies on each table, as on findings (0016):
-- - a user: the one company of the transaction (app.company_id), and only with an active access to it. The user's own
--   actions write here too: „Наред е“ closes the task of its finding;
-- - the system (a background job in the api process, app.actor_kind = 'system', Database.withSystemCompanyTx): the one
--   company of the job;
-- - app_worker: the one company of the job.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['deadlines', 'tasks', 'company_states'] LOOP
    EXECUTE pg_catalog.format(
      'CREATE POLICY %I ON app.%I FOR ALL TO app_api
         USING (company_id IN (SELECT app.accessible_company_ids())
                AND company_id = (SELECT nullif(current_setting(%L, true), %L)::uuid))
         WITH CHECK (company_id IN (SELECT app.accessible_company_ids())
                     AND company_id = (SELECT nullif(current_setting(%L, true), %L)::uuid))',
      t || '_company', t, 'app.company_id', '', 'app.company_id', '');
    EXECUTE pg_catalog.format(
      'CREATE POLICY %I ON app.%I FOR ALL TO app_api
         USING ((SELECT current_setting(%L, true)) = %L
                AND company_id = (SELECT nullif(current_setting(%L, true), %L)::uuid))
         WITH CHECK ((SELECT current_setting(%L, true)) = %L
                     AND company_id = (SELECT nullif(current_setting(%L, true), %L)::uuid))',
      t || '_system', t, 'app.actor_kind', 'system', 'app.company_id', '', 'app.actor_kind', 'system', 'app.company_id', '');
    EXECUTE pg_catalog.format(
      'CREATE POLICY %I ON app.%I FOR ALL TO app_worker
         USING (company_id = (SELECT nullif(current_setting(%L, true), %L)::uuid))
         WITH CHECK (company_id = (SELECT nullif(current_setting(%L, true), %L)::uuid))',
      t || '_worker', t, 'app.company_id', '', 'app.company_id', '');
    EXECUTE pg_catalog.format('CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.%I FOR EACH ROW EXECUTE FUNCTION app.audit_row()', t);
  END LOOP;
END
$$;
--> statement-breakpoint

-- The writes of operations; the reads are the policies of 0020 (operations_select, operations_system,
-- operations_worker). A user makes an operation of the one company of the transaction, with an active access to it
-- („Провери сега“; the creation of a company makes its first, in the context of the new company after its access); the
-- system and app_worker make and end the operations of the one company of their job.
CREATE POLICY operations_company_insert ON app.operations FOR INSERT TO app_api
  WITH CHECK (
    company_id IN (SELECT app.accessible_company_ids())
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY operations_system_insert ON app.operations FOR INSERT TO app_api
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY operations_system_update ON app.operations FOR UPDATE TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  )
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY operations_worker_insert ON app.operations FOR INSERT TO app_worker
  WITH CHECK (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY operations_worker_update ON app.operations FOR UPDATE TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid))
  WITH CHECK (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint

-- tasks.refresh makes the month after the current one (periods; ADR-005 §1: "от tasks.refresh") in the transaction of
-- the system: the one company of the job, as the policies of findings (0016).
CREATE POLICY periods_system ON app.periods FOR ALL TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  )
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint

-- tasks.nightly (ADR-002 §6: "пуска по една tasks.refresh на фирма"): the ids of every company, and nothing else of
-- them, for a transaction of the system only (Database.withSystemTx sets app.actor_kind = 'system'). SECURITY DEFINER of
-- app_owner: RLS shows the system no company without app.company_id.
CREATE FUNCTION app.company_ids_for_jobs() RETURNS SETOF uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF pg_catalog.current_setting('app.actor_kind', true) IS DISTINCT FROM 'system' THEN
    RAISE EXCEPTION 'app.company_ids_for_jobs: only for a transaction of the system';
  END IF;
  RETURN QUERY SELECT c.id FROM app.companies AS c ORDER BY c.id;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.company_ids_for_jobs() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.company_ids_for_jobs() TO app_api, app_worker;
