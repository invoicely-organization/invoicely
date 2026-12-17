-- What a person does with an expense besides confirming it (the spec „Разход от сканирана фактура“): a rejected expense
-- keeps its reason, one of the four, and the text of the reason `other`. No expense could be rejected until now, so no
-- row is without its reason. An expense scanned again after it was confirmed says so while its scan runs: the scan
-- replaces none of its values.
ALTER TABLE "app"."documents" ADD COLUMN "reject_reason" text;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "reject_reason_text" text;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "compare_scan" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_reject_reason_check" CHECK (("direction" = 'expense' and "status" = 'rejected') = ("reject_reason" is not null));--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_reject_reason_value_check" CHECK ("reject_reason" in ('not_invoice', 'duplicate', 'not_ours', 'other'));--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_reject_reason_text_check" CHECK (("reject_reason" is not distinct from 'other') = ("reject_reason_text" is not null));--> statement-breakpoint
-- An expense that was confirmed at some time is never deleted (a move to another company deletes it here too), and
-- never forgets that it was confirmed, whoever asks: it is corrected or rejected.
CREATE FUNCTION app.documents_keep_confirmed_expense() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT OLD.ever_confirmed THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'app.documents: an expense that was confirmed is never deleted'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NOT NEW.ever_confirmed OR NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION 'app.documents: an expense that was confirmed stays one, in its company'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.documents_keep_confirmed_expense() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER keep_confirmed_expense BEFORE UPDATE OR DELETE ON app.documents
  FOR EACH ROW EXECUTE FUNCTION app.documents_keep_confirmed_expense();
