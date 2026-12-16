-- A proforma has no month of the VAT and no month of the accounting: it is not a tax document (not one of ЗДДС
-- чл. 112), so it is in no sales journal, and it records no supply, so nothing of it is posted. „Издай“ gave it both
-- as to an invoice; from now on it gives it none, and the proformas issued until now lose theirs here. Nothing else of
-- them changes: their status, their version and `updated_at` stay, and the audit trigger records the change.
--
-- The trigger keep_issued refuses a change of `vat_period` of an issued document, so it is off for this one update;
-- the migration is one transaction, and it holds the table until the trigger is on again.
ALTER TABLE app.documents DISABLE TRIGGER keep_issued;
--> statement-breakpoint
UPDATE app.documents
   SET vat_period = NULL, accounting_period = NULL
 WHERE kind = 'proforma' AND (vat_period IS NOT NULL OR accounting_period IS NOT NULL);
--> statement-breakpoint
ALTER TABLE app.documents ENABLE TRIGGER keep_issued;
