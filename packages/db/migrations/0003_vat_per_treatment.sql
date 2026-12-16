-- The VAT of a sale once for each treatment, and what an e-invoice asks of a treatment (ADR-0006; the spec „Фактура за
-- продажба“, раздели „ДДС на реда: ставка или основание“ и „Сумите“).
--
-- app.document_vat_totals keeps the base and the VAT of a document for each VAT treatment: the VAT is worked out once
-- for a treatment, from the sum of the values of its lines, not on each line. The lines of a sale keep vat_cents 0.
--
-- app.vat_treatments gets the VAT category of EN 16931 (en16931_category: the codes of UNCL5305), the code of the
-- reason a supply carries no VAT (exemption_reason_code: the code list VATEX) and the kinds of counterparty a line may
-- carry the treatment for (counterparty_types). A reference row is never changed, so each of the nine treatments of a
-- sale to a counterparty gets a version 2 with the new values, and its version 1 points to it (superseded_by_id): a
-- correction, in force from the same day. The two supplies to oneself stay as they are: no line of a document to a
-- counterparty carries them. The database is recreated and seeded again (README "Staging"), so no document keeps a
-- version 1.
CREATE TABLE "app"."document_vat_totals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"vat_treatment_id" uuid NOT NULL,
	"rate_bp" integer,
	"net_cents" bigint DEFAULT 0 NOT NULL,
	"vat_cents" bigint DEFAULT 0 NOT NULL,
	"net_eur_cents" bigint DEFAULT 0 NOT NULL,
	"vat_eur_cents" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "document_vat_totals_company_id_document_id_vat_treatment_id_key" UNIQUE("company_id","document_id","vat_treatment_id"),
	CONSTRAINT "document_vat_totals_rate_bp_check" CHECK ("rate_bp" between 0 and 10000)
);
--> statement-breakpoint
ALTER TABLE "app"."vat_treatments" ADD COLUMN "en16931_category" text;--> statement-breakpoint
ALTER TABLE "app"."vat_treatments" ADD COLUMN "exemption_reason_code" text;--> statement-breakpoint
ALTER TABLE "app"."vat_treatments" ADD COLUMN "counterparty_types" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."document_vat_totals" ADD CONSTRAINT "document_vat_totals_document_fk" FOREIGN KEY ("company_id","document_id") REFERENCES "app"."documents"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."vat_treatments" ADD CONSTRAINT "vat_treatments_en16931_category_check" CHECK ("en16931_category" in ('S', 'Z', 'E', 'AE', 'K', 'G', 'O'));--> statement-breakpoint
ALTER TABLE "app"."vat_treatments" ADD CONSTRAINT "vat_treatments_exemption_reason_code_check" CHECK ("exemption_reason_code" ~ '^VATEX-[A-Z]{2}-[A-Z0-9/-]+$');--> statement-breakpoint
ALTER TABLE "app"."vat_treatments" ADD CONSTRAINT "vat_treatments_counterparty_types_check" CHECK ("counterparty_types" <@ array['bg_company', 'eu_company', 'non_eu_company', 'person']);
--> statement-breakpoint
INSERT INTO app.vat_treatments (id, code, version, valid_from, valid_to, supersedes_id, superseded_by_id, source, approved_by, title, legal_basis, rate_bp, credit, cells, requires_protocol_117, requires_vat_number, vies_kind, saft_tax_code, en16931_category, exemption_reason_code, counterparty_types)
SELECT id, code, version, valid_from, valid_to, supersedes_id, superseded_by_id, source, approved_by, title, legal_basis, rate_bp, credit, cells, requires_protocol_117, requires_vat_number, vies_kind, saft_tax_code, en16931_category, exemption_reason_code, counterparty_types
FROM pg_catalog.jsonb_populate_recordset(NULL::app.vat_treatments, $json$[
  {"id":"019b5c11-0000-7000-8000-000000000101","code":"sale_standard_20","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c11-0000-7000-8000-000000000001","superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, редове П1 и П2; ЗДДС, чл. 66, ал. 1; EN 16931: категорията (UNCL5305) и кодът на основанието (VATEX) са сверени на 16.12.2026 със списъците на кодовете на EN 16931, validation-1.3.17","approved_by":"Константин, Правила за категориите","title":"20%","legal_basis":null,"rate_bp":2000,"credit":"none","cells":{"base":11,"vat":21},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null,"en16931_category":"S","exemption_reason_code":null,"counterparty_types":["bg_company","eu_company","non_eu_company","person"]},
  {"id":"019b5c11-0000-7000-8000-000000000102","code":"sale_reduced_9","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c11-0000-7000-8000-000000000002","superseded_by_id":null,"source":"ЗДДС, чл. 66, ал. 2; ППЗДДС, Приложение № 13 (кл. 13 и 24); EN 16931: категорията (UNCL5305) и кодът на основанието (VATEX) са сверени на 16.12.2026 със списъците на кодовете на EN 16931, validation-1.3.17","approved_by":"по закона (ЗДДС чл. 66, ал. 2), чака потвърждение в INV-72","title":"9%","legal_basis":null,"rate_bp":900,"credit":"none","cells":{"base":13,"vat":24},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null,"en16931_category":"S","exemption_reason_code":null,"counterparty_types":["bg_company","eu_company","non_eu_company","person"]},
  {"id":"019b5c11-0000-7000-8000-000000000103","code":"sale_icd_goods","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c11-0000-7000-8000-000000000003","superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, ред П3а; ЗДДС, чл. 7 и чл. 53, ал. 1; EN 16931: категорията (UNCL5305) и кодът на основанието (VATEX) са сверени на 16.12.2026 със списъците на кодовете на EN 16931, validation-1.3.17","approved_by":"Константин, Правила за категориите","title":"0%: вътреобщностна доставка на стоки","legal_basis":"чл. 53, ал. 1 във връзка с чл. 7 ЗДДС","rate_bp":0,"credit":"none","cells":{"base":15},"requires_protocol_117":false,"requires_vat_number":true,"vies_kind":"goods","saft_tax_code":null,"en16931_category":"K","exemption_reason_code":"VATEX-EU-IC","counterparty_types":["eu_company"]},
  {"id":"019b5c11-0000-7000-8000-000000000104","code":"sale_export_goods","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c11-0000-7000-8000-000000000004","superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, ред П4а; ЗДДС, чл. 28; EN 16931: категорията (UNCL5305) и кодът на основанието (VATEX) са сверени на 16.12.2026 със списъците на кодовете на EN 16931, validation-1.3.17","approved_by":"Константин, Правила за категориите","title":"0%: износ на стоки извън ЕС","legal_basis":"чл. 28 ЗДДС","rate_bp":0,"credit":"none","cells":{"base":14},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null,"en16931_category":"G","exemption_reason_code":"VATEX-EU-G","counterparty_types":["non_eu_company"]},
  {"id":"019b5c11-0000-7000-8000-000000000105","code":"sale_eu_services","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c11-0000-7000-8000-000000000005","superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, ред П3б; ЗДДС, чл. 21, ал. 2; EN 16931: категорията (UNCL5305) и кодът на основанието (VATEX) са сверени на 16.12.2026 със списъците на кодовете на EN 16931, validation-1.3.17","approved_by":"Константин, Правила за категориите","title":"Без ДДС: услуга за фирма от ЕС","legal_basis":"чл. 21, ал. 2 ЗДДС, обратно начисляване","rate_bp":null,"credit":"none","cells":{"base":17},"requires_protocol_117":false,"requires_vat_number":true,"vies_kind":"services","saft_tax_code":null,"en16931_category":"AE","exemption_reason_code":"VATEX-EU-AE","counterparty_types":["eu_company"]},
  {"id":"019b5c11-0000-7000-8000-000000000106","code":"sale_non_eu_services","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c11-0000-7000-8000-000000000006","superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, ред П4б; ЗДДС, чл. 21, ал. 2 и чл. 69, ал. 2; EN 16931: категорията (UNCL5305) и кодът на основанието (VATEX) са сверени на 16.12.2026 със списъците на кодовете на EN 16931, validation-1.3.17","approved_by":"Константин, Правила за категориите","title":"Без ДДС: услуга за клиент извън ЕС","legal_basis":"чл. 21, ал. 2 ЗДДС","rate_bp":null,"credit":"none","cells":{"base":18},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null,"en16931_category":"O","exemption_reason_code":"VATEX-EU-O","counterparty_types":["non_eu_company"]},
  {"id":"019b5c11-0000-7000-8000-000000000107","code":"sale_exempt_housing_rent","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c11-0000-7000-8000-000000000007","superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, ред П5; ЗДДС, чл. 45, ал. 4; EN 16931: категорията (UNCL5305) и кодът на основанието (VATEX) са сверени на 16.12.2026 със списъците на кодовете на EN 16931, validation-1.3.17","approved_by":"Константин, Правила за категориите","title":"Освободена: наем на жилище на физическо лице","legal_basis":"чл. 45, ал. 4 ЗДДС","rate_bp":null,"credit":"none","cells":{"base":19},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null,"en16931_category":"E","exemption_reason_code":null,"counterparty_types":["person"]},
  {"id":"019b5c11-0000-7000-8000-000000000108","code":"sale_exempt_land_buildings","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c11-0000-7000-8000-000000000008","superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, ред П7; ЗДДС, чл. 45, ал. 1 и 3; EN 16931: категорията (UNCL5305) и кодът на основанието (VATEX) са сверени на 16.12.2026 със списъците на кодовете на EN 16931, validation-1.3.17","approved_by":"Константин, Правила за категориите","title":"Освободена: земя и стари сгради","legal_basis":"чл. 45, ал. 1 и 3 ЗДДС","rate_bp":null,"credit":"none","cells":{"base":19},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null,"en16931_category":"E","exemption_reason_code":null,"counterparty_types":["bg_company","eu_company","non_eu_company","person"]},
  {"id":"019b5c11-0000-7000-8000-000000000109","code":"sale_not_registered","version":2,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":"019b5c11-0000-7000-8000-000000000009","superseded_by_id":null,"source":"ЗДДС, чл. 113, ал. 9; EN 16931: категорията (UNCL5305) и кодът на основанието (VATEX) са сверени на 16.12.2026 със списъците на кодовете на EN 16931, validation-1.3.17","approved_by":"по закона (ЗДДС чл. 113, ал. 9), чака потвърждение в INV-72","title":"Без ДДС: фирмата не е регистрирана по ДДС","legal_basis":"чл. 113, ал. 9 ЗДДС","rate_bp":null,"credit":"none","cells":{},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null,"en16931_category":"O","exemption_reason_code":null,"counterparty_types":["bg_company","eu_company","non_eu_company","person"]}
]$json$::jsonb);
--> statement-breakpoint
UPDATE app.vat_treatments AS old SET superseded_by_id = new.id
FROM app.vat_treatments AS new
WHERE new.supersedes_id = old.id AND new.version = 2;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- app.document_vat_totals: the keys to the tables of other modules, the grants, RLS and the triggers, as for the lines.
ALTER TABLE app.document_vat_totals ADD CONSTRAINT document_vat_totals_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
ALTER TABLE app.document_vat_totals ADD CONSTRAINT document_vat_totals_vat_treatment_id_vat_treatments_id_fk
  FOREIGN KEY (vat_treatment_id) REFERENCES app.vat_treatments (id);
--> statement-breakpoint
-- The rows of a draft are written again at every save, as its lines. The worker reads them (the PDF).
GRANT SELECT, INSERT, UPDATE, DELETE ON app.document_vat_totals TO app_api;
--> statement-breakpoint
GRANT SELECT ON app.document_vat_totals TO app_worker;
--> statement-breakpoint
ALTER TABLE app.document_vat_totals ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.document_vat_totals FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY document_vat_totals_company ON app.document_vat_totals FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY document_vat_totals_worker ON app.document_vat_totals FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
-- The job of the PDF reads them in a transaction of the system for one company, as the document and its lines.
CREATE POLICY document_vat_totals_system_select ON app.document_vat_totals FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
-- The sums by treatment of an issued document are not added, changed or deleted. At „Издай“ they are written first
-- and the document is marked issued after them, in one transaction.
CREATE FUNCTION app.document_vat_totals_keep_issued() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  total app.document_vat_totals;
BEGIN
  total := coalesce(NEW, OLD);
  IF EXISTS (SELECT 1 FROM app.documents d WHERE d.id = total.document_id AND d.issued_at IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM app.documents d WHERE d.id = OLD.document_id AND d.issued_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'app.document_vat_totals: the sums of an issued document are not changed'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN total;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.document_vat_totals_keep_issued() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER keep_issued BEFORE INSERT OR UPDATE OR DELETE ON app.document_vat_totals
  FOR EACH ROW EXECUTE FUNCTION app.document_vat_totals_keep_issued();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.document_vat_totals
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
