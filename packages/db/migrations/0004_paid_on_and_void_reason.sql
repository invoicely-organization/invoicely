-- The payment and the void number of a document the company issues. `paid_on` is the day a person marked an issued
-- document paid. A void document keeps its reason, when and by whom; „Анулирай номера“ fills a gap of the sequence with
-- a void invoice that was never issued: it has the number, no counterparty and no lines (ADR-0001).
ALTER TABLE "app"."documents" ADD COLUMN "paid_on" date;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "void_reason" text;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "voided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "voided_by" uuid;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_paid_on_check" CHECK ("paid_on" is null or "issued_at" is not null);--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_void_check" CHECK (("source" = 'issued' and "status" = 'void') = ("void_reason" is not null and "voided_at" is not null and "voided_by" is not null));--> statement-breakpoint
ALTER TABLE app.documents ADD CONSTRAINT documents_voided_by_users_id_fk
  FOREIGN KEY (voided_by) REFERENCES app.users (id);
--> statement-breakpoint
-- An issued document is not changed and not deleted, whoever asks: after „Издай“ its number, dates, snapshots,
-- lines, totals and PDF are locked. What still changes on it: its status (void, posted), what is settled, the day it
-- was paid, its accounting month, the bank account that is removed, and its PDF, once, from none. A void invoice that
-- fills a gap was never issued and is kept the same way: its number stays taken for good.
CREATE OR REPLACE FUNCTION app.documents_keep_issued() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  free CONSTANT text[] := ARRAY['status', 'settled_doc_cents', 'paid_on', 'accounting_period', 'accounting_period_note',
                                'bank_account_id', 'pdf_file_id', 'updated_at', 'version'];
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
     OR (OLD.issued_at IS NULL AND NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'app.documents: an issued document is not changed'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;
