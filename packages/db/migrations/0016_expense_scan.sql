-- The scan of an expense fills it (the spec „Разход от сканирана фактура“, „Сканирането“). A file may hold several
-- documents: each expense keeps the pages of the file that are its own. What the scan read is written by the AI, and
-- the audit says so: a transaction of the AI for one company (Database.withAiCompanyTx, app.actor_kind = 'ai').
ALTER TABLE "app"."documents" ADD COLUMN "page_numbers" integer[];--> statement-breakpoint
-- The AI reads and changes only the expenses of the one company of its transaction, and adds an expense for each
-- other document of a scanned file. It never touches a document the company issues. Without both settings: no rows.
CREATE POLICY documents_ai_select ON app.documents FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'ai'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND direction = 'expense'
  );
--> statement-breakpoint
CREATE POLICY documents_ai_insert ON app.documents FOR INSERT TO app_api
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'ai'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND direction = 'expense'
  );
--> statement-breakpoint
CREATE POLICY documents_ai_update ON app.documents FOR UPDATE TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'ai'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND direction = 'expense'
  )
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'ai'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND direction = 'expense'
  );
--> statement-breakpoint
-- The lines by rate of a scanned expense: the ones before go and the scanned ones take their place. The triggers of
-- the table keep the sums of an issued document from any change, of the AI too.
CREATE POLICY document_vat_totals_ai ON app.document_vat_totals FOR ALL TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'ai'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  )
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'ai'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
