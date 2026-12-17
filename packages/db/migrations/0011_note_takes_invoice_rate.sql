-- Which rate turns the sums of a document in another currency into euro (ADR-0006): the one for the date of its tax
-- event, or, of a note, the one its invoice was issued with. Every document until now was made with the rate for its
-- own date, and the documents issued until now keep it and their sums: the default says so, and adding a column with a
-- default fires no trigger of the rows.
ALTER TABLE "app"."documents" ADD COLUMN "fx_rate_basis" text DEFAULT 'tax_event_date' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_fx_rate_basis_check" CHECK ("fx_rate_basis" in ('tax_event_date', 'invoice'));
--> statement-breakpoint
-- A note that is still a draft is not issued yet: it takes the rate of its invoice, as a new one does. Its sums in euro
-- are worked out again each time it is read and at „Издай“.
UPDATE app.documents
   SET fx_rate_basis = 'invoice'
 WHERE source = 'issued' AND status = 'draft' AND kind IN ('credit_note', 'debit_note');
