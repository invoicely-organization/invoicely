-- The drawer of an expense: the form with its three groups, the lines by rate and what is flagged.
--
-- A line by rate of an expense is a row of app.document_vat_totals, as printed in the document: it has its base and its
-- VAT once a person or the scan gives them, and its sums in euro once the expense is confirmed (no sum is not a sum of
-- 0,00). The documents get what the form keeps: the description, the IBAN of the supplier, the invoice a note names,
-- what VIES said of the supplier, and the warnings a person marked „Вярно е“.
ALTER TABLE "app"."document_vat_totals" ALTER COLUMN "net_cents" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."document_vat_totals" ALTER COLUMN "vat_cents" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."document_vat_totals" ALTER COLUMN "net_eur_cents" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."document_vat_totals" ALTER COLUMN "vat_eur_cents" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "supplier_iban" text;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "corrected_number" text;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "corrected_issue_date" date;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "supplier_check" jsonb;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "dismissed_problems" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_sale_sums_check" CHECK ("direction" <> 'sale' or ("net_cents" is not null and "vat_cents" is not null and "gross_cents" is not null));
--> statement-breakpoint
-- A sale always has the four sums of each of its treatments: only a line by rate of an expense waits for them.
CREATE FUNCTION app.document_vat_totals_sale_sums() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF (NEW.net_cents IS NULL OR NEW.vat_cents IS NULL OR NEW.net_eur_cents IS NULL OR NEW.vat_eur_cents IS NULL)
     AND EXISTS (SELECT 1 FROM app.documents d WHERE d.id = NEW.document_id AND d.direction = 'sale') THEN
    RAISE EXCEPTION 'app.document_vat_totals: a sale has the base and the VAT of each of its treatments'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.document_vat_totals_sale_sums() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER sale_sums BEFORE INSERT OR UPDATE ON app.document_vat_totals
  FOR EACH ROW EXECUTE FUNCTION app.document_vat_totals_sale_sums();
--> statement-breakpoint
-- The VAT treatments of an expense (the spec „Разход от сканирана фактура“, „Третиранията на ДДС за разход“): new rows
-- of the reference table, next to the ones of a sale; no row that is there is changed. The right to a tax credit and
-- the cells of the VAT return are not decided here: they are of the sector of the VAT.
INSERT INTO app.vat_treatments (id, code, version, valid_from, valid_to, supersedes_id, superseded_by_id, source, approved_by, title, legal_basis, rate_bp, credit, cells, requires_protocol_117, requires_vat_number, vies_kind, saft_tax_code, en16931_category, exemption_reason_code, counterparty_types)
SELECT id, code, version, valid_from, valid_to, supersedes_id, superseded_by_id, source, approved_by, title, legal_basis, rate_bp, credit, cells, requires_protocol_117, requires_vat_number, vies_kind, saft_tax_code, en16931_category, exemption_reason_code, counterparty_types
FROM pg_catalog.jsonb_populate_recordset(NULL::app.vat_treatments, $json$[
  {"id":"019b5c11-0000-7000-8000-000000000201","code":"expense_standard_20","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"Спецификация „Разход от сканирана фактура“ (INV-271), раздел „Третиранията на ДДС за разход“, 17.12.2026: начислен ДДС от български доставчик; ЗДДС, чл. 66, ал. 1. Правото на данъчен кредит и клетките на декларацията не се решават тук: остават за сектора за ДДС","approved_by":"Йоан, спецификация „Разход от сканирана фактура“","title":"20%","legal_basis":null,"rate_bp":2000,"credit":"none","cells":{},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null,"en16931_category":null,"exemption_reason_code":null,"counterparty_types":[]},
  {"id":"019b5c11-0000-7000-8000-000000000202","code":"expense_reduced_9","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"Спецификация „Разход от сканирана фактура“ (INV-271), раздел „Третиранията на ДДС за разход“, 17.12.2026: начислен ДДС от български доставчик; ЗДДС, чл. 66, ал. 2. Правото на данъчен кредит и клетките на декларацията не се решават тук: остават за сектора за ДДС","approved_by":"Йоан, спецификация „Разход от сканирана фактура“","title":"9%","legal_basis":null,"rate_bp":900,"credit":"none","cells":{},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null,"en16931_category":null,"exemption_reason_code":null,"counterparty_types":[]},
  {"id":"019b5c11-0000-7000-8000-000000000203","code":"expense_zero_0","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"Спецификация „Разход от сканирана фактура“ (INV-271), раздел „Третиранията на ДДС за разход“, 17.12.2026: начислен ДДС от български доставчик с нулева ставка. Правото на данъчен кредит и клетките на декларацията не се решават тук: остават за сектора за ДДС","approved_by":"Йоан, спецификация „Разход от сканирана фактура“","title":"0%","legal_basis":null,"rate_bp":0,"credit":"none","cells":{},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null,"en16931_category":null,"exemption_reason_code":null,"counterparty_types":[]},
  {"id":"019b5c11-0000-7000-8000-000000000204","code":"expense_reverse_charge","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"Спецификация „Разход от сканирана фактура“ (INV-271), раздел „Третиранията на ДДС за разход“, 17.12.2026: услуга или стока от доставчик от ЕС или от трета страна, без начислен ДДС; протоколът е по ЗДДС, чл. 117. Правото на данъчен кредит и клетките на декларацията не се решават тук: остават за сектора за ДДС","approved_by":"Йоан, спецификация „Разход от сканирана фактура“","title":"Обратно начисляване","legal_basis":null,"rate_bp":null,"credit":"none","cells":{},"requires_protocol_117":true,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null,"en16931_category":null,"exemption_reason_code":null,"counterparty_types":[]},
  {"id":"019b5c11-0000-7000-8000-000000000205","code":"expense_no_vat","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"Спецификация „Разход от сканирана фактура“ (INV-271), раздел „Третиранията на ДДС за разход“, 17.12.2026: освободена доставка или доставчик, който не е регистриран по ДДС. Правото на данъчен кредит и клетките на декларацията не се решават тук: остават за сектора за ДДС","approved_by":"Йоан, спецификация „Разход от сканирана фактура“","title":"Без ДДС","legal_basis":null,"rate_bp":null,"credit":"none","cells":{},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null,"en16931_category":null,"exemption_reason_code":null,"counterparty_types":[]}
]$json$::jsonb);
