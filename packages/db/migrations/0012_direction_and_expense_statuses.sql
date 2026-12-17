-- The direction of a document takes the words of GLOSSARY.md: `sale` and `expense`, for what was `outgoing` and
-- `incoming`. The statuses of the old process of the uploads (`uploaded`, `extracted`, `review`), which no document
-- ever had, go; an expense has the four of GLOSSARY.md: `scanning`, `awaiting_confirmation`, `confirmed`, `rejected`.
ALTER TABLE "app"."document_kinds" DROP CONSTRAINT "document_kinds_direction_check";--> statement-breakpoint
ALTER TABLE "app"."documents" DROP CONSTRAINT "documents_direction_check";--> statement-breakpoint
ALTER TABLE "app"."documents" DROP CONSTRAINT "documents_status_check";--> statement-breakpoint
-- Every document until now is renamed, the issued ones too: only the word changes, nothing of what the document says.
-- Their status, their version and `updated_at` stay, and the audit trigger records the change. The trigger keep_issued
-- refuses a change of `direction` of an issued document, so it is off for this one update; the migration is one
-- transaction, and it holds the table until the trigger is on again.
ALTER TABLE app.documents DISABLE TRIGGER keep_issued;
--> statement-breakpoint
UPDATE app.documents
   SET direction = CASE direction WHEN 'outgoing' THEN 'sale' ELSE 'expense' END
 WHERE direction IN ('outgoing', 'incoming');
--> statement-breakpoint
ALTER TABLE app.documents ENABLE TRIGGER keep_issued;
--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_direction_check" CHECK ("direction" in ('sale', 'expense'));--> statement-breakpoint
-- A document with one of the three statuses that go would stop the migration here: none is renamed silently.
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_status_check" CHECK ("status" in ('draft', 'scanning', 'awaiting_confirmation', 'confirmed', 'rejected', 'ready', 'posted', 'exported', 'void'));--> statement-breakpoint
-- A reference row is never changed, so each of the five kinds for one direction gets a version 2 with the new word, and
-- its version 1 points to it (superseded_by_id): a version 2 differs from its version 1 in `direction` only. The three
-- kinds for both directions stay as they are.
INSERT INTO app.document_kinds (id, code, version, valid_from, valid_to, supersedes_id, superseded_by_id, source, approved_by, title, direction, nap_doc_type_code)
SELECT id, code, version, valid_from, valid_to, supersedes_id, superseded_by_id, source, approved_by, title, direction, nap_doc_type_code
FROM pg_catalog.jsonb_populate_recordset(NULL::app.document_kinds, $json$[
  {"id":"019b5c10-0000-7000-8000-000000000104","code":"protocol_117","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c10-0000-7000-8000-000000000004","superseded_by_id":null,"source":"ППЗДДС, чл. 113 и Приложение № 12 (колона „Вид на документа“ на дневниците)","approved_by":null,"title":"Протокол по чл. 117","direction":"sale","nap_doc_type_code":"09"},
  {"id":"019b5c10-0000-7000-8000-000000000105","code":"sales_report","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c10-0000-7000-8000-000000000005","superseded_by_id":null,"source":"ППЗДДС, чл. 113 и Приложение № 12 (колона „Вид на документа“ на дневниците)","approved_by":null,"title":"Отчет за продажбите","direction":"sale","nap_doc_type_code":"81"},
  {"id":"019b5c10-0000-7000-8000-000000000106","code":"customs_declaration","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c10-0000-7000-8000-000000000006","superseded_by_id":null,"source":"ППЗДДС, чл. 113 и Приложение № 12 (колона „Вид на документа“ на дневниците)","approved_by":null,"title":"Митническа декларация","direction":"expense","nap_doc_type_code":"07"},
  {"id":"019b5c10-0000-7000-8000-000000000107","code":"other","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c10-0000-7000-8000-000000000007","superseded_by_id":null,"source":"ППЗДДС, чл. 113 и Приложение № 12 (колона „Вид на документа“ на дневниците)","approved_by":null,"title":"Друг документ","direction":"expense","nap_doc_type_code":"09"},
  {"id":"019b5c10-0000-7000-8000-000000000108","code":"proforma","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c10-0000-7000-8000-000000000008","superseded_by_id":null,"source":"ADR-0001: проформата не е данъчен документ и не влиза в дневниците по ДДС","approved_by":null,"title":"Проформа","direction":"sale","nap_doc_type_code":null}
]$json$::jsonb);
--> statement-breakpoint
UPDATE app.document_kinds SET superseded_by_id = '019b5c10-0000-7000-8000-000000000104' WHERE id = '019b5c10-0000-7000-8000-000000000004';
--> statement-breakpoint
UPDATE app.document_kinds SET superseded_by_id = '019b5c10-0000-7000-8000-000000000105' WHERE id = '019b5c10-0000-7000-8000-000000000005';
--> statement-breakpoint
UPDATE app.document_kinds SET superseded_by_id = '019b5c10-0000-7000-8000-000000000106' WHERE id = '019b5c10-0000-7000-8000-000000000006';
--> statement-breakpoint
UPDATE app.document_kinds SET superseded_by_id = '019b5c10-0000-7000-8000-000000000107' WHERE id = '019b5c10-0000-7000-8000-000000000007';
--> statement-breakpoint
UPDATE app.document_kinds SET superseded_by_id = '019b5c10-0000-7000-8000-000000000108' WHERE id = '019b5c10-0000-7000-8000-000000000008';
--> statement-breakpoint
-- The keys and the EXCLUDE of a reference table are checked at the end of the transaction; they are checked now, so
-- the table can take its CHECK in this one.
SET CONSTRAINTS ALL IMMEDIATE;
--> statement-breakpoint
-- NOT VALID: the five versions 1 keep the old word, as rows of a reference table keep everything, and are not checked;
-- every row written from now on is.
ALTER TABLE "app"."document_kinds" ADD CONSTRAINT "document_kinds_direction_check" CHECK ("direction" in ('sale', 'expense', 'both')) NOT VALID;
