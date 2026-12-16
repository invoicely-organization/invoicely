-- The numbering by ADR-0001. A draft has its number from the start and keeps it at „Издай“; the next number is the
-- largest number of the documents of the sequence plus one, the drafts too, so a sequence has no counter and no start
-- number. A company has two sequences: the invoices with the notes, and the proformas; the sequences of the protocols
-- under чл. 117 and of the sales reports go. The number of a document is once in its sequence (two partial unique
-- indexes on app.documents), so two drafts never carry the same number. The proforma becomes a kind of document; it
-- is in no VAT journal, so its kind has no code of the column „Вид на документа“.
ALTER TABLE "app"."documents" DROP CONSTRAINT "documents_requested_number_check";--> statement-breakpoint
ALTER TABLE "app"."documents" DROP CONSTRAINT "documents_kind_check";--> statement-breakpoint
ALTER TABLE "app"."documents" DROP CONSTRAINT "documents_draft_check";--> statement-breakpoint
ALTER TABLE "app"."number_sequences" DROP CONSTRAINT "number_sequences_last_number_check";--> statement-breakpoint
ALTER TABLE "app"."number_sequences" DROP CONSTRAINT "number_sequences_kind_check";--> statement-breakpoint
ALTER TABLE "app"."document_kinds" ALTER COLUMN "nap_doc_type_code" DROP NOT NULL;--> statement-breakpoint
-- The drafts written before this migration have no number: each takes the next one of its company, in the order they
-- were made (an id is a UUID v7). The number they asked for goes with its column.
WITH last AS (
  SELECT d.company_id, max(d.number::bigint) AS number
    FROM app.documents AS d
   WHERE d.source = 'issued' AND d.number IS NOT NULL
   GROUP BY d.company_id
), unnumbered AS (
  SELECT d.id, d.company_id, row_number() OVER (PARTITION BY d.company_id ORDER BY d.id) AS place
    FROM app.documents AS d
   WHERE d.source = 'issued' AND d.number IS NULL
)
UPDATE app.documents AS d
   SET number = lpad((coalesce(l.number, 0) + u.place)::text, 10, '0')
  FROM unnumbered AS u
  LEFT JOIN last AS l ON l.company_id = u.company_id
 WHERE d.id = u.id;
--> statement-breakpoint
-- No document was ever issued in the two sequences that go, so they have no issued numbers.
DELETE FROM app.number_sequences WHERE kind IN ('protocol_117', 'sales_report');
--> statement-breakpoint
CREATE UNIQUE INDEX "documents_invoice_number_key" ON "app"."documents" USING btree ("company_id","number") WHERE "source" = 'issued' and "kind" <> 'proforma';--> statement-breakpoint
CREATE UNIQUE INDEX "documents_proforma_number_key" ON "app"."documents" USING btree ("company_id","number") WHERE "source" = 'issued' and "kind" = 'proforma';--> statement-breakpoint
ALTER TABLE "app"."documents" DROP COLUMN "requested_number";--> statement-breakpoint
ALTER TABLE "app"."number_sequences" DROP COLUMN "updated_at";--> statement-breakpoint
ALTER TABLE "app"."number_sequences" DROP COLUMN "version";--> statement-breakpoint
ALTER TABLE "app"."number_sequences" DROP COLUMN "last_number";--> statement-breakpoint
ALTER TABLE "app"."number_sequences" DROP COLUMN "start_number_set_at";--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_issued_number_check" CHECK ("source" <> 'issued' or ("number" is not null and "number" ~ '^[0-9]{10}$'));--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_kind_check" CHECK ("kind" in ('invoice', 'debit_note', 'credit_note', 'proforma', 'protocol_117', 'sales_report', 'customs_declaration', 'other', 'receipt'));--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_draft_check" CHECK ("status" <> 'draft' or "issued_at" is null);--> statement-breakpoint
ALTER TABLE "app"."number_sequences" ADD CONSTRAINT "number_sequences_kind_check" CHECK ("kind" in ('invoice', 'proforma'));
-- A sequence is only made now, at the first „Издай“ in it, and never changed.
REVOKE UPDATE ON app.number_sequences FROM app_api;
--> statement-breakpoint
INSERT INTO app.document_kinds (id, code, version, valid_from, valid_to, supersedes_id, superseded_by_id, source, approved_by, title, direction, nap_doc_type_code)
SELECT id, code, version, valid_from, valid_to, supersedes_id, superseded_by_id, source, approved_by, title, direction, nap_doc_type_code
FROM pg_catalog.jsonb_populate_recordset(NULL::app.document_kinds, $json$[
  {"id":"019b5c10-0000-7000-8000-000000000008","code":"proforma","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"ADR-0001: проформата не е данъчен документ и не влиза в дневниците по ДДС","approved_by":null,"title":"Проформа","direction":"outgoing","nap_doc_type_code":null}
]$json$::jsonb);
