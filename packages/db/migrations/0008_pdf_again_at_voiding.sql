-- „Анулирай“ makes the PDF of the document again: the archive copy kept at „Издай“ does not say „АНУЛИРАНА“. The
-- update that makes an issued document void may also empty `pdf_file_id`, and the job invoicing.pdf then keeps the
-- copy of the void document in it. Nothing else of the rule changes (see 0006): a file once kept is replaced at no
-- other moment, and a void document stays void.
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
     OR (OLD.pdf_file_id IS NOT NULL AND NEW.pdf_file_id IS DISTINCT FROM OLD.pdf_file_id
         AND NOT (OLD.status <> 'void' AND NEW.status = 'void' AND NEW.pdf_file_id IS NULL))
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
