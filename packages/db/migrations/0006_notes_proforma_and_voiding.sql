-- The notes, the proforma and „Анулирай“. A note says why it is issued (`reason`); a document made in the place of a
-- void one points to it (`replaces_document_id`, ЗДДС чл. 116, ал. 1). „Анулирай“ of an issued document writes its
-- reason, when and by whom on the document and on its number among the issued ones.
ALTER TABLE "app"."documents" ADD COLUMN "replaces_document_id" uuid;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_replaces_document_fk" FOREIGN KEY ("company_id","replaces_document_id") REFERENCES "app"."documents"("company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- An issued document is not changed and not deleted, whoever asks (see 0004). „Анулирай“ is the one more change: the
-- reason, when and by whom are written once, together with the status void, and a void document stays void with them.
CREATE OR REPLACE FUNCTION app.documents_keep_issued() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  free CONSTANT text[] := ARRAY['status', 'settled_doc_cents', 'paid_on', 'accounting_period', 'accounting_period_note',
                                'bank_account_id', 'pdf_file_id', 'updated_at', 'version',
                                'void_reason', 'voided_at', 'voided_by'];
BEGIN
  IF OLD.issued_at IS NULL AND NOT (OLD.source = 'issued' AND OLD.status = 'void') THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'app.documents: an issued document is never deleted'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF (pg_catalog.to_jsonb(NEW) - free) IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - free)
     OR (OLD.pdf_file_id IS NOT NULL AND NEW.pdf_file_id IS DISTINCT FROM OLD.pdf_file_id)
     OR (NEW.bank_account_id IS NOT NULL AND NEW.bank_account_id IS DISTINCT FROM OLD.bank_account_id)
     OR (OLD.issued_at IS NULL AND NEW.status IS DISTINCT FROM OLD.status)
     OR (OLD.status = 'void' AND NEW.status IS DISTINCT FROM OLD.status)
     OR ((NEW.void_reason, NEW.voided_at, NEW.voided_by) IS DISTINCT FROM (OLD.void_reason, OLD.voided_at, OLD.voided_by)
         AND NOT (OLD.status <> 'void' AND NEW.status = 'void')) THEN
    RAISE EXCEPTION 'app.documents: an issued document is not changed'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
-- The number of a void document stays in its sequence as void, with the reason, who and when (ADR-0001): app_api may
-- write only those on an issued number.
GRANT UPDATE (status, void_reason, voided_by, voided_at) ON app.issued_numbers TO app_api;
