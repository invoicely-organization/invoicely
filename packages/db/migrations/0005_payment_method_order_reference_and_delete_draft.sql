-- A draft in the panel. A document the company issues says how it is paid (by bank, in cash, with a card) and carries
-- the number of the order of the client; a document made before this has no payment method and is read as by bank. A
-- line of a draft says whether „Издай“ keeps it as a product. „Изтрий“ removes a draft, so app_api may delete a
-- document: the trigger documents_keep_issued still refuses an issued and a void one, whoever asks.
ALTER TABLE "app"."document_lines" ADD COLUMN "save_as_product" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "payment_method" text;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "order_reference" text;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_payment_method_check" CHECK ("payment_method" in ('bank_transfer', 'cash', 'card'));--> statement-breakpoint
GRANT DELETE ON app.documents TO app_api;
