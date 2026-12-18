-- The kind and the currency of an expense are not guessed (the spec „Разход от сканирана фактура“, the decision of
-- 18.12.2026): an expense that is being scanned, awaits a confirmation or is rejected may have neither, until the scan
-- reads them or a person chooses them. A sale, and a confirmed expense, always have both. The rows there are keep what
-- they have: which of them were taken as an invoice in euro without being read is not known.
ALTER TABLE "app"."documents" ALTER COLUMN "kind" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."documents" ALTER COLUMN "currency" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_kind_currency_check" CHECK (("direction" <> 'sale' and "status" <> 'confirmed') or ("kind" is not null and "currency" is not null));
