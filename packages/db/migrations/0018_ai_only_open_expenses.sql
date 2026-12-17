-- The AI writes only what a scan writes (ADR-0005; the spec „Разход от сканирана фактура“, „Сканирането“): an expense
-- that is being scanned, which its scan leaves awaiting a confirmation, and the lines by rate of such an expense. The
-- policy of 0016 on the sums by rate named no document, so a transaction of the AI reached the sums of a sale of the
-- company too; and the ones on the documents named no status, so it reached a confirmed or a rejected expense.
DROP POLICY document_vat_totals_ai ON app.document_vat_totals;
--> statement-breakpoint
-- The lines by rate of a scanned expense: the ones before go and the scanned ones take their place, after the scan
-- left the expense awaiting a confirmation. The document is read through the policies of the AI on the documents:
-- only an expense of the company of the transaction.
CREATE POLICY document_vat_totals_ai ON app.document_vat_totals FOR ALL TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'ai'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM app.documents d
       WHERE d.company_id = document_vat_totals.company_id AND d.id = document_vat_totals.document_id
         AND d.direction = 'expense' AND d.status IN ('scanning', 'awaiting_confirmation')
    )
  )
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'ai'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM app.documents d
       WHERE d.company_id = document_vat_totals.company_id AND d.id = document_vat_totals.document_id
         AND d.direction = 'expense' AND d.status IN ('scanning', 'awaiting_confirmation')
    )
  );
--> statement-breakpoint
-- A new expense of another document of a scanned file starts as one being scanned.
DROP POLICY documents_ai_insert ON app.documents;
--> statement-breakpoint
CREATE POLICY documents_ai_insert ON app.documents FOR INSERT TO app_api
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'ai'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND direction = 'expense'
    AND status = 'scanning'
  );
--> statement-breakpoint
-- Only an expense that is being scanned is changed, and it stays one or awaits a confirmation. The AI still reads
-- every expense of the company (documents_ai_select): the pages the other expenses of a file have, a rejected one too.
DROP POLICY documents_ai_update ON app.documents;
--> statement-breakpoint
CREATE POLICY documents_ai_update ON app.documents FOR UPDATE TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'ai'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND direction = 'expense'
    AND status = 'scanning'
  )
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'ai'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND direction = 'expense'
    AND status IN ('scanning', 'awaiting_confirmation')
  );
