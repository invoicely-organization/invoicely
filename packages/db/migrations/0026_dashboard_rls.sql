-- The read of the dashboard (INV-88; ADR-002 §5 "Четене през фирми: само таблото"; ADR-003 §17; ADR-001 §8): the state
-- of every company (company_states) and its legal deadlines (deadlines, „Следващите 7 дни“), read across the companies
-- of a workspace in the transaction of Database.withWorkspaceReadTx: a user (app.actor_kind 'user', app.user_id), no
-- app.company_id, read only. As companies_select (0008): only the companies with an active access of the user. The
-- policies of 0022 stay for the transaction of one company and for the system. Runs as app_owner.
CREATE POLICY company_states_dashboard ON app.company_states FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'user'
    AND (SELECT nullif(current_setting('app.company_id', true), '')) IS NULL
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY deadlines_dashboard ON app.deadlines FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'user'
    AND (SELECT nullif(current_setting('app.company_id', true), '')) IS NULL
    AND company_id IN (SELECT app.accessible_company_ids())
  );
