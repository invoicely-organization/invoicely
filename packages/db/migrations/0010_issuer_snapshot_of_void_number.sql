-- A void number that fills a gap keeps the snapshot of its issuer, as an issued document does: „Анулирай номера“ writes
-- the company as it is at that moment into `issuer_snapshot`, with no bank account, and the sheet, the PDF and the
-- panel of the void number read it. A later change of the name or the address of the company does not touch it.
-- The void numbers made before this keep none: each takes the company as it is now, the one their sheet showed until
-- now. The rule that keeps a void number unchanged is lifted for this one update.
ALTER TABLE app.documents DISABLE TRIGGER keep_issued;
--> statement-breakpoint
UPDATE app.documents d
   SET issuer_snapshot = jsonb_build_object(
         'name', coalesce(c.name, ''), 'eik', c.eik, 'vatNumber', c.vat_number,
         'vatRegisteredFrom', c.vat_registered_from::text, 'street', c.street, 'streetNumber', c.street_no,
         'postalCode', c.postal_code, 'city', c.city, 'country', c.country, 'iban', null, 'bankName', null)
  FROM app.companies c
 WHERE c.id = d.company_id AND d.source = 'issued' AND d.status = 'void' AND d.issued_at IS NULL
   AND d.issuer_snapshot IS NULL;
--> statement-breakpoint
ALTER TABLE app.documents ENABLE TRIGGER keep_issued;
--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_void_number_check" CHECK (not ("source" = 'issued' and "status" = 'void' and "issued_at" is null) or "issuer_snapshot" is not null);
