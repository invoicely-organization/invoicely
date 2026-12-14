-- The whole schema of the database in one migration. The API runs it on an empty database at start, with the role
-- app_owner (the role of the migrations), in one transaction. Later changes are new migrations after this one.
--
-- First the tables, as drizzle-kit writes them from the schema in packages/db/src; then, by hand, what Drizzle cannot
-- say: the roles and the closed database, the audit log with its monthly parts, the keys between the tables of two
-- modules, row level security, the reference tables with their data, and the search in Latin letters.
--
-- Every table in app follows the same pattern: ENABLE and FORCE RLS, policies that return no row without the settings
-- of the transaction (app.user_id, app.company_id), explicit grants, the audit trigger (app.audit_row) and its owner
-- in packages/db/owners.ts. The settings are set by the API per transaction; the reasons are in ADR-0005.
CREATE SCHEMA "app";
--> statement-breakpoint
CREATE TABLE "app"."company_access" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"granted_by" uuid NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "company_access_role_check" CHECK ("role" in ('accountant', 'company_owner'))
);
--> statement-breakpoint
CREATE TABLE "app"."invitations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"workspace_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"all_companies" boolean NOT NULL,
	"company_id" uuid,
	"token_hash" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	CONSTRAINT "invitations_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "invitations_created_by_idempotency_key_key" UNIQUE("created_by","idempotency_key"),
	CONSTRAINT "invitations_role_check" CHECK ("role" in ('accountant', 'company_owner')),
	CONSTRAINT "invitations_company_check" CHECK (("app"."invitations"."role" = 'company_owner') = ("app"."invitations"."company_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "app"."users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"email" text NOT NULL,
	"full_name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."workspace_members" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"all_companies" boolean NOT NULL,
	CONSTRAINT "workspace_members_workspace_id_user_id_key" UNIQUE("workspace_id","user_id"),
	CONSTRAINT "workspace_members_role_check" CHECK ("role" in ('workspace_owner', 'accountant'))
);
--> statement-breakpoint
CREATE TABLE "app"."workspaces" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"name" text NOT NULL,
	"closed_at" timestamp with time zone,
	"updated_by" uuid
);
--> statement-breakpoint
CREATE TABLE "app"."files" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"storage_path" text NOT NULL,
	"sha256" text NOT NULL,
	"mime" text NOT NULL,
	"size" bigint NOT NULL,
	"original_name" text NOT NULL,
	CONSTRAINT "files_company_id_sha256_key" UNIQUE("company_id","sha256"),
	CONSTRAINT "files_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "files_size_check" CHECK ("size" >= 0)
);
--> statement-breakpoint
CREATE TABLE "app"."bank_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" uuid,
	"company_id" uuid NOT NULL,
	"iban" text NOT NULL,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"bank_code" text,
	"bank_name" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	CONSTRAINT "bank_accounts_company_id_iban_key" UNIQUE("company_id","iban"),
	CONSTRAINT "bank_accounts_iban_check" CHECK ("iban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
	CONSTRAINT "bank_accounts_currency_check" CHECK ("currency" in ('EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CZK', 'DKK', 'HUF', 'PLN', 'RON', 'SEK', 'NOK', 'ISK', 'TRY', 'AUD', 'CAD', 'CNY', 'HKD', 'NZD', 'SGD', 'KRW', 'ZAR', 'INR', 'BRL', 'MXN', 'ILS', 'IDR', 'MYR', 'PHP', 'THB')),
	CONSTRAINT "bank_accounts_bank_code_check" CHECK ("bank_code" ~ '^[A-Z]{4}$'),
	CONSTRAINT "bank_accounts_bank_name_check" CHECK (length("bank_name") between 1 and 200)
);
--> statement-breakpoint
CREATE TABLE "app"."companies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" uuid,
	"workspace_id" uuid NOT NULL,
	"eik" text NOT NULL,
	"name" text NOT NULL,
	"vat_number" text,
	"vat_registered_from" date,
	"street" text,
	"street_no" text,
	"city" text,
	"postal_code" text,
	"region" text,
	"country" text DEFAULT 'BG' NOT NULL,
	"phone" text,
	"email" text,
	"start_date" date NOT NULL,
	"registered_on" date,
	"vat_deregistered_at" date,
	"settings" jsonb DEFAULT '{"hasEmployees":true}'::jsonb NOT NULL,
	CONSTRAINT "companies_workspace_id_eik_key" UNIQUE("workspace_id","eik"),
	CONSTRAINT "companies_eik_check" CHECK ("eik" ~ '^[0-9]{9}([0-9]{4})?$'),
	CONSTRAINT "companies_country_check" CHECK ("country" ~ '^[A-Z]{2}$'),
	CONSTRAINT "companies_registered_on_check" CHECK ("registered_on" <= "start_date"),
	CONSTRAINT "companies_name_check" CHECK (length("name") between 1 and 200),
	CONSTRAINT "companies_settings_check" CHECK (jsonb_typeof("settings" -> 'hasEmployees') = 'boolean'),
	CONSTRAINT "companies_vat_deregistered_at_check" CHECK ("vat_deregistered_at" is null or "vat_deregistered_at" >= "vat_registered_from")
);
--> statement-breakpoint
CREATE TABLE "app"."counterparties" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" uuid,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_latin" text,
	"eik" text,
	"vat_number" text,
	"id_type" integer NOT NULL,
	"registration_number" text,
	"country" text NOT NULL,
	"street" text,
	"street_no" text,
	"city" text,
	"postal_code" text,
	"region" text,
	"is_person" boolean DEFAULT false NOT NULL,
	"related_party_from" date,
	"related_party_to" date,
	CONSTRAINT "counterparties_company_id_eik_key" UNIQUE("company_id","eik"),
	CONSTRAINT "counterparties_company_id_vat_number_key" UNIQUE("company_id","vat_number"),
	CONSTRAINT "counterparties_company_id_id_key" UNIQUE("company_id","id"),
	CONSTRAINT "counterparties_id_type_check" CHECK ("id_type" in (10, 11, 12, 14, 15)),
	CONSTRAINT "counterparties_name_check" CHECK (length("name") between 1 and 200),
	CONSTRAINT "counterparties_eik_check" CHECK ("eik" ~ '^[0-9]{9}([0-9]{4})?$'),
	CONSTRAINT "counterparties_vat_number_check" CHECK ("vat_number" ~ '^[A-Z]{2}[A-Z0-9]{2,12}$'),
	CONSTRAINT "counterparties_country_check" CHECK ("country" ~ '^[A-Z]{2}$'),
	CONSTRAINT "counterparties_person_check" CHECK (not "is_person" or ("eik" is null and "vat_number" is null and "registration_number" is null)),
	CONSTRAINT "counterparties_related_party_check" CHECK ("related_party_to" >= "related_party_from")
);
--> statement-breakpoint
CREATE TABLE "app"."counterparty_ibans" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"counterparty_id" uuid NOT NULL,
	"iban" text NOT NULL,
	CONSTRAINT "counterparty_ibans_company_id_counterparty_id_iban_key" UNIQUE("company_id","counterparty_id","iban"),
	CONSTRAINT "counterparty_ibans_iban_check" CHECK ("iban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$')
);
--> statement-breakpoint
CREATE TABLE "app"."vies_checks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"counterparty_id" uuid NOT NULL,
	"vat_number" text NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"valid" boolean NOT NULL,
	"returned_name" text,
	CONSTRAINT "vies_checks_vat_number_check" CHECK ("vat_number" ~ '^[A-Z]{2}[A-Z0-9]{2,12}$')
);
--> statement-breakpoint
CREATE TABLE "app"."document_kinds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"version" integer NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"supersedes_id" uuid,
	"superseded_by_id" uuid,
	"source" text NOT NULL,
	"approved_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" text NOT NULL,
	"direction" text NOT NULL,
	"nap_doc_type_code" text NOT NULL,
	CONSTRAINT "document_kinds_direction_check" CHECK ("direction" in ('incoming', 'outgoing', 'both')),
	CONSTRAINT "document_kinds_nap_doc_type_code_check" CHECK ("nap_doc_type_code" ~ '^[0-9]{2}$')
);
--> statement-breakpoint
CREATE TABLE "app"."document_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"description" text,
	"product_id" uuid,
	"unit_code" text,
	"quantity" numeric(18, 4),
	"unit_price" numeric(18, 4),
	"net_cents" bigint DEFAULT 0 NOT NULL,
	"vat_cents" bigint DEFAULT 0 NOT NULL,
	"net_eur_cents" bigint DEFAULT 0 NOT NULL,
	"vat_eur_cents" bigint DEFAULT 0 NOT NULL,
	"rate_bp" integer,
	"category_id" uuid,
	"vat_treatment_id" uuid,
	"posting_rule_id" uuid,
	"vehicle_id" uuid,
	"field_sources" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "document_lines_company_id_document_id_line_no_key" UNIQUE("company_id","document_id","line_no"),
	CONSTRAINT "document_lines_line_no_check" CHECK ("line_no" >= 1),
	CONSTRAINT "document_lines_unit_code_check" CHECK ("unit_code" in ('H87', 'HUR', 'DAY', 'MON', 'ANN', 'KGM', 'GRM', 'TNE', 'LTR', 'MTR', 'MTK', 'MTQ', 'KMT', 'KWH', 'SET')),
	CONSTRAINT "document_lines_rate_bp_check" CHECK ("rate_bp" between 0 and 10000)
);
--> statement-breakpoint
CREATE TABLE "app"."documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"kind" text NOT NULL,
	"doc_type_code" text,
	"number" text,
	"requested_number" text,
	"issue_date" date,
	"tax_event_date" date,
	"due_date" date,
	"vat_period" text,
	"accounting_period" text,
	"accounting_period_note" text,
	"counterparty_id" uuid,
	"counterparty_snapshot" jsonb,
	"issuer_snapshot" jsonb,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"fx_rate" numeric(18, 6),
	"fx_rate_date" date,
	"fx_rate_source" text,
	"net_cents" bigint DEFAULT 0 NOT NULL,
	"vat_cents" bigint DEFAULT 0 NOT NULL,
	"gross_cents" bigint DEFAULT 0 NOT NULL,
	"net_eur_cents" bigint DEFAULT 0 NOT NULL,
	"vat_eur_cents" bigint DEFAULT 0 NOT NULL,
	"gross_eur_cents" bigint DEFAULT 0 NOT NULL,
	"settled_doc_cents" bigint DEFAULT 0 NOT NULL,
	"totals_source" text NOT NULL,
	"is_self_billing" boolean DEFAULT false NOT NULL,
	"status" text NOT NULL,
	"source" text NOT NULL,
	"file_id" uuid,
	"pdf_file_id" uuid,
	"corrects_document_id" uuid,
	"based_on_document_id" uuid,
	"issued_at" timestamp with time zone,
	"issued_by" uuid,
	"field_sources" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"note" text,
	"bank_account_id" uuid,
	CONSTRAINT "documents_company_id_id_key" UNIQUE("company_id","id"),
	CONSTRAINT "documents_direction_check" CHECK ("direction" in ('incoming', 'outgoing')),
	CONSTRAINT "documents_kind_check" CHECK ("kind" in ('invoice', 'debit_note', 'credit_note', 'protocol_117', 'sales_report', 'customs_declaration', 'other', 'receipt')),
	CONSTRAINT "documents_status_check" CHECK ("status" in ('draft', 'uploaded', 'extracted', 'review', 'ready', 'posted', 'exported', 'void')),
	CONSTRAINT "documents_source_check" CHECK ("source" in ('upload', 'issued', 'import')),
	CONSTRAINT "documents_totals_source_check" CHECK ("totals_source" in ('lines', 'printed')),
	CONSTRAINT "documents_fx_rate_source_check" CHECK ("fx_rate_source" in ('ecb', 'bnb', 'fixed', 'manual')),
	CONSTRAINT "documents_doc_type_code_check" CHECK ("doc_type_code" ~ '^[0-9]{2}$'),
	CONSTRAINT "documents_requested_number_check" CHECK ("requested_number" ~ '^[0-9]{10}$'),
	CONSTRAINT "documents_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "documents_vat_period_check" CHECK ("vat_period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "documents_accounting_period_check" CHECK ("accounting_period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "documents_issued_check" CHECK (("issued_at" is null and "issued_by" is null) or ("number" is not null and "issue_date" is not null and "tax_event_date" is not null and "issued_by" is not null and "counterparty_snapshot" is not null and "issuer_snapshot" is not null)),
	CONSTRAINT "documents_draft_check" CHECK ("status" <> 'draft' or ("number" is null and "issued_at" is null))
);
--> statement-breakpoint
CREATE TABLE "app"."products" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"cn8_code" text,
	"unit_code" text NOT NULL,
	"default_unit_price" numeric(18, 4),
	"is_stock" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "products_company_id_code_key" UNIQUE("company_id","code"),
	CONSTRAINT "products_company_id_id_key" UNIQUE("company_id","id"),
	CONSTRAINT "products_code_check" CHECK (length("code") between 1 and 35),
	CONSTRAINT "products_name_check" CHECK (length("name") between 1 and 200),
	CONSTRAINT "products_kind_check" CHECK ("kind" in ('goods', 'service')),
	CONSTRAINT "products_cn8_code_check" CHECK ("cn8_code" ~ '^[0-9]{8}$'),
	CONSTRAINT "products_service_cn8_code_check" CHECK ("kind" <> 'service' or coalesce("cn8_code", '') = '00000000'),
	CONSTRAINT "products_unit_code_check" CHECK ("unit_code" in ('H87', 'HUR', 'DAY', 'MON', 'ANN', 'KGM', 'GRM', 'TNE', 'LTR', 'MTR', 'MTK', 'MTQ', 'KMT', 'KWH', 'SET')),
	CONSTRAINT "products_default_unit_price_check" CHECK ("default_unit_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "app"."vat_treatments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"version" integer NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"supersedes_id" uuid,
	"superseded_by_id" uuid,
	"source" text NOT NULL,
	"approved_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" text NOT NULL,
	"legal_basis" text,
	"rate_bp" integer,
	"credit" text NOT NULL,
	"cells" jsonb NOT NULL,
	"requires_protocol_117" boolean NOT NULL,
	"requires_vat_number" boolean NOT NULL,
	"vies_kind" text,
	"saft_tax_code" text,
	CONSTRAINT "vat_treatments_rate_bp_check" CHECK ("rate_bp" between 0 and 10000),
	CONSTRAINT "vat_treatments_credit_check" CHECK ("credit" in ('full', 'none', 'partial')),
	CONSTRAINT "vat_treatments_cells_check" CHECK (jsonb_typeof("cells") = 'object'),
	CONSTRAINT "vat_treatments_vies_kind_check" CHECK ("vies_kind" in ('goods', 'services'))
);
--> statement-breakpoint
CREATE TABLE "app"."issued_numbers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"sequence_id" uuid NOT NULL,
	"number" bigint NOT NULL,
	"document_id" uuid,
	"origin" text NOT NULL,
	"status" text DEFAULT 'issued' NOT NULL,
	"void_reason" text,
	"voided_by" uuid,
	"voided_at" timestamp with time zone,
	CONSTRAINT "issued_numbers_company_id_sequence_id_number_key" UNIQUE("company_id","sequence_id","number"),
	CONSTRAINT "issued_numbers_number_check" CHECK ("number" between 1 and 9999999999),
	CONSTRAINT "issued_numbers_origin_check" CHECK ("origin" in ('platform', 'external', 'import')),
	CONSTRAINT "issued_numbers_status_check" CHECK ("status" in ('issued', 'void')),
	CONSTRAINT "issued_numbers_void_check" CHECK (("status" = 'void') = ("void_reason" is not null and "voided_by" is not null and "voided_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "app"."number_sequences" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"last_number" bigint DEFAULT 0 NOT NULL,
	"width" integer DEFAULT 10 NOT NULL,
	"start_number_set_at" timestamp with time zone,
	CONSTRAINT "number_sequences_company_id_kind_key" UNIQUE("company_id","kind"),
	CONSTRAINT "number_sequences_company_id_id_key" UNIQUE("company_id","id"),
	CONSTRAINT "number_sequences_kind_check" CHECK ("kind" in ('invoice', 'protocol_117', 'sales_report')),
	CONSTRAINT "number_sequences_last_number_check" CHECK ("last_number" between 0 and 9999999999),
	CONSTRAINT "number_sequences_width_check" CHECK ("width" = 10)
);
--> statement-breakpoint
CREATE TABLE "app"."idempotency_keys" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid NOT NULL,
	"key" text NOT NULL,
	"company_id" uuid,
	"request_hash" text NOT NULL,
	"response_status" integer NOT NULL,
	"response_body" jsonb NOT NULL,
	CONSTRAINT "idempotency_keys_user_id_key_key" UNIQUE("user_id","key")
);
--> statement-breakpoint
CREATE TABLE "app"."operations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"requested_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"progress" jsonb,
	"result" jsonb,
	"error" jsonb,
	"finished_at" timestamp with time zone,
	CONSTRAINT "operations_status_check" CHECK ("status" in ('queued', 'running', 'succeeded', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "app"."company_access" ADD CONSTRAINT "company_access_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."invitations" ADD CONSTRAINT "invitations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "app"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."workspace_members" ADD CONSTRAINT "workspace_members_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "app"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."workspace_members" ADD CONSTRAINT "workspace_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."bank_accounts" ADD CONSTRAINT "bank_accounts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "app"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."companies" ADD CONSTRAINT "companies_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "app"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."counterparty_ibans" ADD CONSTRAINT "counterparty_ibans_counterparty_fk" FOREIGN KEY ("company_id","counterparty_id") REFERENCES "app"."counterparties"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."vies_checks" ADD CONSTRAINT "vies_checks_counterparty_fk" FOREIGN KEY ("company_id","counterparty_id") REFERENCES "app"."counterparties"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."document_lines" ADD CONSTRAINT "document_lines_document_fk" FOREIGN KEY ("company_id","document_id") REFERENCES "app"."documents"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."document_lines" ADD CONSTRAINT "document_lines_product_fk" FOREIGN KEY ("company_id","product_id") REFERENCES "app"."products"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_corrects_document_fk" FOREIGN KEY ("company_id","corrects_document_id") REFERENCES "app"."documents"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD CONSTRAINT "documents_based_on_document_fk" FOREIGN KEY ("company_id","based_on_document_id") REFERENCES "app"."documents"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."issued_numbers" ADD CONSTRAINT "issued_numbers_sequence_fk" FOREIGN KEY ("company_id","sequence_id") REFERENCES "app"."number_sequences"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "company_access_company_id_user_id_key" ON "app"."company_access" USING btree ("company_id","user_id") WHERE revoked_at is null;--> statement-breakpoint
CREATE INDEX "company_access_user_id_company_id_idx" ON "app"."company_access" USING btree ("user_id","company_id");--> statement-breakpoint
CREATE INDEX "invitations_workspace_id_idx" ON "app"."invitations" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "workspace_members_user_id_idx" ON "app"."workspace_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_accounts_one_default_idx" ON "app"."bank_accounts" USING btree ("company_id") WHERE "is_default";--> statement-breakpoint
CREATE INDEX "companies_workspace_id_idx" ON "app"."companies" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "counterparty_ibans_company_id_iban_idx" ON "app"."counterparty_ibans" USING btree ("company_id","iban");--> statement-breakpoint
CREATE INDEX "vies_checks_company_id_counterparty_id_checked_at_idx" ON "app"."vies_checks" USING btree ("company_id","counterparty_id","checked_at");--> statement-breakpoint
CREATE INDEX "documents_company_id_vat_period_idx" ON "app"."documents" USING btree ("company_id","vat_period");--> statement-breakpoint
CREATE INDEX "documents_company_id_accounting_period_idx" ON "app"."documents" USING btree ("company_id","accounting_period");--> statement-breakpoint
CREATE INDEX "documents_company_id_status_idx" ON "app"."documents" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "documents_company_id_counterparty_id_number_idx" ON "app"."documents" USING btree ("company_id","counterparty_id","number");--> statement-breakpoint
CREATE INDEX "operations_company_id_status_idx" ON "app"."operations" USING btree ("company_id","status");
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The closed database: roles and the rights on schema app.
-- Only app_owner bypasses RLS. app_api (the requests) and app_worker (the jobs) see rows only through the policies;
-- anon and authenticated of Supabase have no right in app at all, and public has no tables. check:roles checks this.
--
-- app_owner and app_api are made with their passwords outside the migrations; a role is created here only when it is
-- missing, and no password is ever set or changed here. app_worker gets LOGIN and its password with the worker.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'app_api') THEN
    CREATE ROLE app_api NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'app_worker') THEN
    CREATE ROLE app_worker NOLOGIN NOBYPASSRLS;
  END IF;
  -- Nobody connects as audit_writer: it owns audit_log and the functions that write it.
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'audit_writer') THEN
    CREATE ROLE audit_writer NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;
--> statement-breakpoint
-- The migrations create the audit objects as audit_writer (SET ROLE), so app_owner is a member of it.
GRANT audit_writer TO app_owner;
--> statement-breakpoint
-- Functions are not executable by PUBLIC (that would include anon and authenticated); each one is granted by name.
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE audit_writer REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON SCHEMA app FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA app TO app_api, app_worker;
--> statement-breakpoint
-- audit_writer creates the monthly parts of audit_log in app, so it may create in the schema.
GRANT USAGE, CREATE ON SCHEMA app TO audit_writer;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The audit log, owned by audit_writer. app_api and app_worker have no right on it at all: they write it
-- only through the trigger and app.audit_event(...), which run with the rights of audit_writer.
SET LOCAL ROLE audit_writer;
--> statement-breakpoint
CREATE TABLE app.audit_log (
  id uuid NOT NULL,
  at timestamp with time zone NOT NULL,
  actor_kind text NOT NULL CONSTRAINT audit_log_actor_kind_check CHECK (actor_kind IN ('user', 'system', 'ai')),
  actor_user_id uuid,
  workspace_id uuid,
  company_id uuid,
  table_name text,
  row_id uuid,
  action text NOT NULL CONSTRAINT audit_log_action_check CHECK (action IN ('insert', 'update', 'delete', 'event')),
  changes jsonb,
  event_kind text,
  request_id text,
  CONSTRAINT audit_log_pkey PRIMARY KEY (id, at),
  CONSTRAINT audit_log_event_kind_check CHECK ((action = 'event') = (event_kind IS NOT NULL))
) PARTITION BY RANGE (at);
--> statement-breakpoint
-- The history of a row, in every part.
CREATE INDEX audit_log_company_table_row_idx ON app.audit_log (company_id, table_name, row_id);
--> statement-breakpoint
-- One login row per session of Supabase Auth (app.audit_event('login', ...)).
CREATE INDEX audit_log_login_session_idx ON app.audit_log ((changes ->> 'session_id')) WHERE action = 'event' AND event_kind = 'login';
--> statement-breakpoint
ALTER TABLE app.audit_log ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.audit_log FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- A row is written only for the user of the transaction (app.user_id), or for none when no user is set. Nobody may
-- update or delete a row: there is no policy for it, and FORCE holds the owner to that too.
CREATE POLICY audit_log_insert ON app.audit_log FOR INSERT TO audit_writer
  WITH CHECK (actor_user_id IS NOT DISTINCT FROM (SELECT nullif(current_setting('app.user_id', true), '')::uuid));
--> statement-breakpoint
-- app.audit_event reads the login rows to write one per session.
CREATE POLICY audit_log_login_lookup ON app.audit_log FOR SELECT TO audit_writer
  USING (action = 'event' AND event_kind = 'login');
--> statement-breakpoint
-- The parts: the current month and 3 ahead, by UTC months. Later parts come from the queue audit.partitions
-- (app.audit_create_partitions below). A part is not dropped earlier than 10 years (Закон за счетоводството, чл. 12).
DO $$
DECLARE
  first_month date := date_trunc('month', now() AT TIME ZONE 'UTC')::date;
  month_start date;
  part text;
BEGIN
  FOR i IN 0..3 LOOP
    month_start := (first_month + make_interval(months => i))::date;
    part := 'audit_log_' || to_char(month_start, 'YYYY_MM');
    EXECUTE format(
      'CREATE TABLE app.%I PARTITION OF app.audit_log FOR VALUES FROM (%L) TO (%L)',
      part,
      to_char(month_start, 'YYYY-MM-DD') || ' 00:00:00+00',
      to_char((month_start + interval '1 month')::date, 'YYYY-MM-DD') || ' 00:00:00+00'
    );
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', part);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', part);
    EXECUTE format(
      'CREATE POLICY %I ON app.%I FOR INSERT TO audit_writer WITH CHECK (actor_user_id IS NOT DISTINCT FROM (SELECT nullif(current_setting(%L, true), %L)::uuid))',
      part || '_insert', part, 'app.user_id', ''
    );
  END LOOP;
END
$$;
--> statement-breakpoint
-- UUID v7 for the rows the database writes itself: 48 bits of Unix milliseconds, then random bits.
CREATE FUNCTION app.uuid_v7() RETURNS uuid
LANGUAGE sql VOLATILE SET search_path = '' AS $$
  SELECT encode(
    set_bit(set_bit(
      overlay(uuid_send(gen_random_uuid())
        PLACING substring(int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3)
        FROM 1 FOR 6),
      52, 1), 53, 1),
    'hex')::uuid
$$;
--> statement-breakpoint
-- The audit trigger of every table in app. Who acted comes from the settings of the transaction
-- (app.user_id, app.actor_kind, app.request_id); changes is the new row on insert, only the changed fields on update
-- ({"role": ["accountant", "workspace_owner"]}) and the old row on delete. A field of an ЕГН (egn*) is written only as
-- "changed".
CREATE FUNCTION app.audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  new_row jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN pg_catalog.to_jsonb(NEW) END;
  old_row jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN pg_catalog.to_jsonb(OLD) END;
  row_data jsonb := coalesce(new_row, old_row);
  changed jsonb := '{}'::jsonb;
  field text;
  user_id uuid := nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    FOR field IN SELECT pg_catalog.jsonb_object_keys(new_row) LOOP
      IF new_row -> field IS DISTINCT FROM old_row -> field THEN
        changed := changed || pg_catalog.jsonb_build_object(
          field,
          CASE WHEN field LIKE 'egn%' THEN pg_catalog.to_jsonb('changed'::text)
               ELSE pg_catalog.jsonb_build_array(old_row -> field, new_row -> field) END
        );
      END IF;
    END LOOP;
    IF changed = '{}'::jsonb THEN
      RETURN NULL;
    END IF;
  ELSE
    SELECT coalesce(pg_catalog.jsonb_object_agg(e.key, CASE WHEN e.key LIKE 'egn%' THEN pg_catalog.to_jsonb('changed'::text) ELSE e.value END), '{}'::jsonb)
      INTO changed
      FROM pg_catalog.jsonb_each(row_data) AS e;
  END IF;

  INSERT INTO app.audit_log (id, at, actor_kind, actor_user_id, workspace_id, company_id, table_name, row_id, action, changes, request_id)
  VALUES (
    app.uuid_v7(),
    pg_catalog.clock_timestamp(),
    coalesce(nullif(pg_catalog.current_setting('app.actor_kind', true), ''), CASE WHEN user_id IS NULL THEN 'system' ELSE 'user' END),
    user_id,
    CASE
      WHEN TG_TABLE_NAME = 'workspaces' THEN (row_data ->> 'id')::uuid
      WHEN row_data ? 'workspace_id' THEN (row_data ->> 'workspace_id')::uuid
      ELSE nullif(pg_catalog.current_setting('app.workspace_id', true), '')::uuid
    END,
    CASE
      WHEN row_data ? 'company_id' THEN (row_data ->> 'company_id')::uuid
      ELSE nullif(pg_catalog.current_setting('app.company_id', true), '')::uuid
    END,
    TG_TABLE_NAME,
    (row_data ->> 'id')::uuid,
    pg_catalog.lower(TG_OP),
    changed,
    nullif(pg_catalog.current_setting('app.request_id', true), '')
  );
  RETURN NULL;
END
$$;
--> statement-breakpoint
-- An event without a row change (login, export, submission, lock, unlock with a reason). For a login
-- with details.session_id it writes one row per session: following requests, a refreshed token and parallel first
-- requests of the same session return the row already written (the lock serialises them).
CREATE FUNCTION app.audit_event(kind text, details jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  session_key text := details ->> 'session_id';
  existing uuid;
  new_id uuid := app.uuid_v7();
  user_id uuid := nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid;
BEGIN
  IF kind IS NULL OR kind = '' THEN
    RAISE EXCEPTION 'app.audit_event: kind is required';
  END IF;
  IF kind = 'login' AND session_key IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app.audit_event:login:' || session_key, 0));
    SELECT a.id INTO existing
      FROM app.audit_log AS a
      WHERE a.action = 'event' AND a.event_kind = 'login' AND a.changes ->> 'session_id' = session_key
      LIMIT 1;
    IF existing IS NOT NULL THEN
      RETURN existing;
    END IF;
  END IF;

  INSERT INTO app.audit_log (id, at, actor_kind, actor_user_id, workspace_id, company_id, action, changes, event_kind, request_id)
  VALUES (
    new_id,
    pg_catalog.clock_timestamp(),
    coalesce(nullif(pg_catalog.current_setting('app.actor_kind', true), ''), CASE WHEN user_id IS NULL THEN 'system' ELSE 'user' END),
    user_id,
    nullif(pg_catalog.current_setting('app.workspace_id', true), '')::uuid,
    nullif(pg_catalog.current_setting('app.company_id', true), '')::uuid,
    'event',
    details,
    kind,
    nullif(pg_catalog.current_setting('app.request_id', true), '')
  );
  RETURN new_id;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.uuid_v7() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.audit_row() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.audit_event(text, jsonb) FROM PUBLIC;
--> statement-breakpoint
-- app_api and app_worker may only call app.audit_event; they have no right on audit_log.
GRANT EXECUTE ON FUNCTION app.audit_event(text, jsonb) TO app_api, app_worker;
--> statement-breakpoint
-- The protections of a part of audit_log, the same for a monthly and for the spare one: ENABLE and FORCE RLS and the
-- insert policy. Only audit.partitions and this migration call it; no role of the app may.
CREATE FUNCTION app.audit_protect_part(part text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  EXECUTE pg_catalog.format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', part);
  EXECUTE pg_catalog.format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', part);
  EXECUTE pg_catalog.format(
    'CREATE POLICY %I ON app.%I FOR INSERT TO audit_writer WITH CHECK (actor_user_id IS NOT DISTINCT FROM (SELECT nullif(current_setting(%L, true), %L)::uuid))',
    part || '_insert', part, 'app.user_id', ''
  );
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.audit_protect_part(text) FROM PUBLIC;
--> statement-breakpoint
-- The spare part of audit_log (DEFAULT), for a server that sleeps and misses the queue that makes the parts. A row
-- whose month has no part goes into it, so a write of the app never fails for a missing part. The same protections as
-- a monthly part: owned by audit_writer, ENABLE and FORCE RLS, the insert policy, no right for app_api and app_worker.
CREATE TABLE app.audit_log_default PARTITION OF app.audit_log DEFAULT;
--> statement-breakpoint
SELECT app.audit_protect_part('audit_log_default');
--> statement-breakpoint
-- The queue audit.partitions: makes the missing monthly parts from the current month to `months_ahead` months ahead,
-- and the rows of the spare part go to the parts of their months. Postgres refuses a new part while the spare one
-- holds rows of its month, so the spare part is taken off the table, a part is made for every month it holds, its rows
-- are copied there unchanged, and a new empty spare part is put back; all in the transaction of the call, with the
-- table locked, so no row is lost and a writer only waits. Returns how many monthly parts it made. A monthly part is
-- never dropped (Закон за счетоводството, чл. 12).
CREATE FUNCTION app.audit_create_partitions(months_ahead integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  first_month date := pg_catalog.date_trunc('month', pg_catalog.now() AT TIME ZONE 'UTC')::date;
  month_start date;
  month_end date;
  part text;
  created integer := 0;
  spare_off boolean := false;
  held bigint := 0;
  moved bigint := 0;
  moved_now bigint;
BEGIN
  IF months_ahead IS NULL OR months_ahead < 0 OR months_ahead > 12 THEN
    RAISE EXCEPTION 'app.audit_create_partitions: months_ahead must be between 0 and 12';
  END IF;

  -- An empty spare part has no pages; one that ever got a row is taken off, emptied and replaced.
  IF pg_catalog.pg_relation_size('app.audit_log_default'::pg_catalog.regclass) > 0 THEN
    LOCK TABLE app.audit_log IN ACCESS EXCLUSIVE MODE;
    ALTER TABLE app.audit_log DETACH PARTITION app.audit_log_default;
    -- Off the table, its owner reads it (FORCE would hide its rows from audit_writer too).
    ALTER TABLE app.audit_log_default NO FORCE ROW LEVEL SECURITY;
    SELECT pg_catalog.count(*) INTO held FROM app.audit_log_default;
    spare_off := true;
  END IF;

  -- The months ahead and, with the spare part off, the months of its rows.
  FOR month_start IN
    SELECT m.month_start FROM (
      SELECT (first_month + pg_catalog.make_interval(months => i))::date AS month_start
        FROM pg_catalog.generate_series(0, months_ahead) AS i
      UNION
      SELECT pg_catalog.date_trunc('month', d.at AT TIME ZONE 'UTC')::date FROM app.audit_log_default AS d WHERE spare_off
    ) AS m ORDER BY m.month_start
  LOOP
    part := 'audit_log_' || pg_catalog.to_char(month_start, 'YYYY_MM');
    CONTINUE WHEN pg_catalog.to_regclass(pg_catalog.format('app.%I', part)) IS NOT NULL;
    month_end := (month_start + interval '1 month')::date;
    EXECUTE pg_catalog.format(
      'CREATE TABLE app.%I PARTITION OF app.audit_log FOR VALUES FROM (%L) TO (%L)',
      part,
      pg_catalog.to_char(month_start, 'YYYY-MM-DD') || ' 00:00:00+00',
      pg_catalog.to_char(month_end, 'YYYY-MM-DD') || ' 00:00:00+00'
    );
    IF spare_off THEN
      -- The rows go in before the policy of the part: it lets a writer add only rows of the user of its transaction.
      EXECUTE pg_catalog.format(
        'INSERT INTO app.%I SELECT * FROM app.audit_log_default AS d WHERE d.at >= %L::timestamptz AND d.at < %L::timestamptz',
        part,
        pg_catalog.to_char(month_start, 'YYYY-MM-DD') || ' 00:00:00+00',
        pg_catalog.to_char(month_end, 'YYYY-MM-DD') || ' 00:00:00+00'
      );
      GET DIAGNOSTICS moved_now = ROW_COUNT;
      moved := moved + moved_now;
    END IF;
    PERFORM app.audit_protect_part(part);
    created := created + 1;
  END LOOP;

  IF spare_off THEN
    IF moved IS DISTINCT FROM held THEN
      RAISE EXCEPTION 'app.audit_create_partitions: % rows in the spare part, % moved', held, moved;
    END IF;
    DROP TABLE app.audit_log_default;
    CREATE TABLE app.audit_log_default PARTITION OF app.audit_log DEFAULT;
    PERFORM app.audit_protect_part('audit_log_default');
  END IF;
  RETURN created;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.audit_create_partitions(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.audit_create_partitions(integer) TO app_api, app_worker;
--> statement-breakpoint
RESET ROLE;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- Users, workspaces and their members (module workspaces).
-- The workspaces of the user of the transaction (app.user_id). SECURITY DEFINER of app_owner (BYPASSRLS), so that the
-- policies of workspace_members can ask it without asking themselves. Without app.user_id: no workspace.
CREATE FUNCTION app.member_workspace_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.workspace_id FROM app.workspace_members AS m
  WHERE m.user_id = nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.member_workspace_ids() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.member_workspace_ids() TO app_api, app_worker;
--> statement-breakpoint
-- DELETE only on workspace_members: a member is removed; users and workspaces are never deleted (a workspace is
-- closed with closed_at).
GRANT SELECT, INSERT, UPDATE ON app.users, app.workspaces, app.workspace_members TO app_api, app_worker;
--> statement-breakpoint
GRANT DELETE ON app.workspace_members TO app_api, app_worker;
--> statement-breakpoint
ALTER TABLE app.users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.users FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.workspaces ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.workspaces FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.workspace_members ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.workspace_members FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Policies: "no setting, no rows". The user sees himself and the members of his workspaces; creating a workspace and
-- its first member comes with the registration, below.
CREATE POLICY users_select ON app.users FOR SELECT TO app_api, app_worker
  USING (
    id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    OR id IN (SELECT m.user_id FROM app.workspace_members AS m)
  );
--> statement-breakpoint
CREATE POLICY users_insert ON app.users FOR INSERT TO app_api, app_worker
  WITH CHECK (id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY users_update ON app.users FOR UPDATE TO app_api, app_worker
  USING (id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid))
  WITH CHECK (id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY workspaces_select ON app.workspaces FOR SELECT TO app_api, app_worker
  USING (id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE POLICY workspaces_update ON app.workspaces FOR UPDATE TO app_api, app_worker
  USING (id IN (SELECT app.member_workspace_ids()))
  WITH CHECK (id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE POLICY workspace_members_select ON app.workspace_members FOR SELECT TO app_api, app_worker
  USING (workspace_id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE POLICY workspace_members_insert ON app.workspace_members FOR INSERT TO app_api, app_worker
  WITH CHECK (workspace_id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE POLICY workspace_members_update ON app.workspace_members FOR UPDATE TO app_api, app_worker
  USING (workspace_id IN (SELECT app.member_workspace_ids()))
  WITH CHECK (workspace_id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE POLICY workspace_members_delete ON app.workspace_members FOR DELETE TO app_api, app_worker
  USING (workspace_id IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.users
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.workspaces
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.workspace_members
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The framework of every reference table.
-- A reference table is shared by all companies, keeps one row per version of a code, and is written only by
-- migrations. It is made with the common columns (referenceColumns() in packages/db/src/app-schema.ts), listed in
-- packages/db/src/reference-tables.ts and set up with one line in its migration:
--   CALL app.make_reference_table('vat_treatments');
-- That gives it the common constraints, the deferred self references, the EXCLUDE against overlapping versions, the
-- index (code, valid_from), SELECT only for app_api and app_worker, RLS with a read-only policy, the trigger that lets a
-- row change only valid_to and superseded_by_id (once each, from empty) and the audit trigger. The CI checks are
-- check:roles, check:reference (the tables against packages/db/reference/*.json) and check:reference-migrations.

-- btree_gist gives the gist operator class for `code WITH =` in the EXCLUDE. Where it is already installed
-- (Supabase puts extensions in schema `extensions`) nothing happens; else it goes into a schema of its own, owned by
-- app_owner, because public has no CREATE right for app_owner and app takes no objects that are not ours.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_extension WHERE extname = 'btree_gist') THEN
    CREATE SCHEMA IF NOT EXISTS app_extensions;
    REVOKE ALL ON SCHEMA app_extensions FROM PUBLIC;
    CREATE EXTENSION btree_gist WITH SCHEMA app_extensions;
  END IF;
END
$$;
--> statement-breakpoint
-- A reference row is never deleted or truncated, and an UPDATE may only set valid_to or superseded_by_id from empty to a
-- value, once each; anything else is an error, for the migrations too. It holds for app_owner too: a trigger, not a
-- grant, so the role of the migrations cannot get around it.
CREATE FUNCTION app.reference_row_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'app.%: a reference table is never truncated', TG_TABLE_NAME
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'app.% %: a reference row is never deleted; a new value is a new version', TG_TABLE_NAME, OLD.id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (pg_catalog.to_jsonb(NEW) - 'valid_to' - 'superseded_by_id') IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - 'valid_to' - 'superseded_by_id') THEN
    RAISE EXCEPTION 'app.% %: a reference row changes only valid_to and superseded_by_id; a new value is a new version', TG_TABLE_NAME, OLD.id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.valid_to IS NOT NULL AND NEW.valid_to IS DISTINCT FROM OLD.valid_to THEN
    RAISE EXCEPTION 'app.% %: valid_to is already %, it is set only once', TG_TABLE_NAME, OLD.id, OLD.valid_to
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.superseded_by_id IS NOT NULL AND NEW.superseded_by_id IS DISTINCT FROM OLD.superseded_by_id THEN
    RAISE EXCEPTION 'app.% %: superseded_by_id is already %, it is set only once', TG_TABLE_NAME, OLD.id, OLD.superseded_by_id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
-- Sets up app.<table_name> as a reference table; see the top of this file.
CREATE PROCEDURE app.make_reference_table(table_name text)
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  t text := pg_catalog.format('app.%I', table_name);
BEGIN
  -- The common constraints.
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (version >= 1)', t, table_name || '_version_check');
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (valid_to IS NULL OR valid_to >= valid_from)', t, table_name || '_valid_to_check');
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (pg_catalog.btrim(source) <> %L)', t, table_name || '_source_check', '');
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (supersedes_id <> id AND superseded_by_id <> id)', t, table_name || '_not_self_check');
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I UNIQUE (code, version)', t, table_name || '_code_version_key');
  -- A correction may be written before or after the row it corrects gets superseded_by_id, in the same migration.
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (supersedes_id) REFERENCES %s (id) DEFERRABLE INITIALLY DEFERRED', t, table_name || '_supersedes_id_fk', t);
  EXECUTE pg_catalog.format('ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (superseded_by_id) REFERENCES %s (id) DEFERRABLE INITIALLY DEFERRED', t, table_name || '_superseded_by_id_fk', t);
  -- Two versions of one code in force on one day are refused; a corrected version (superseded_by_id set) does not take
  -- part. Deferred to the end of the transaction, because the correction goes in before the old row is superseded.
  EXECUTE pg_catalog.format(
    'ALTER TABLE %s ADD CONSTRAINT %I EXCLUDE USING gist (code WITH =, pg_catalog.daterange(valid_from, valid_to, %L) WITH &&) WHERE (superseded_by_id IS NULL) DEFERRABLE INITIALLY DEFERRED',
    t, table_name || '_no_overlap', '[]'
  );
  -- The version is chosen by date with an index (code, valid_from).
  EXECUTE pg_catalog.format('CREATE INDEX %I ON %s (code, valid_from)', table_name || '_code_valid_from_idx', t);

  -- Read only for app_api and app_worker; nothing for anyone else. Only migrations write.
  EXECUTE pg_catalog.format('REVOKE ALL ON %s FROM PUBLIC', t);
  EXECUTE pg_catalog.format('REVOKE ALL ON %s FROM app_api, app_worker', t);
  EXECUTE pg_catalog.format('GRANT SELECT ON %s TO app_api, app_worker', t);
  EXECUTE pg_catalog.format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
  EXECUTE pg_catalog.format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
  -- The rows are shared by every company: the policy reads all of them and allows nothing else.
  EXECUTE pg_catalog.format('CREATE POLICY %I ON %s FOR SELECT TO app_api, app_worker USING (true)', table_name || '_read', t);

  EXECUTE pg_catalog.format('CREATE TRIGGER reference_row_guard BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION app.reference_row_guard()', t);
  EXECUTE pg_catalog.format('CREATE TRIGGER reference_no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION app.reference_row_guard()', t);
  EXECUTE pg_catalog.format('CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION app.audit_row()', t);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.reference_row_guard() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON PROCEDURE app.make_reference_table(text) FROM PUBLIC;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The registration creates the workspace.
-- In one transaction the api, as app_api with app.user_id of the new user, writes the user, a new workspace and the
-- user's membership with role workspace_owner. The policies of workspace_members let a member add others only to his
-- own workspaces; these two allow exactly the first step and nothing more.

-- The workspaces the user of the transaction created that have no member yet: the one the registration has just
-- written. SECURITY DEFINER of app_owner (BYPASSRLS), as app.member_workspace_ids, so the policy of workspace_members
-- can ask it without asking the policies of workspaces. Without app.user_id: none.
CREATE FUNCTION app.new_own_workspace_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT w.id FROM app.workspaces AS w
  WHERE w.created_by = nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid
    AND NOT EXISTS (SELECT 1 FROM app.workspace_members AS m WHERE m.workspace_id = w.id)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.new_own_workspace_ids() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.new_own_workspace_ids() TO app_api, app_worker;
--> statement-breakpoint
-- A user creates a workspace only as himself, and only an open one.
CREATE POLICY workspaces_insert ON app.workspaces FOR INSERT TO app_api
  WITH CHECK (
    created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND closed_at IS NULL
  );
--> statement-breakpoint
-- The first member of a workspace the user has just created is the user himself, as its owner with all companies
-- (the owner always has all companies).
CREATE POLICY workspace_members_insert_owner ON app.workspace_members FOR INSERT TO app_api
  WITH CHECK (
    user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND role = 'workspace_owner'
    AND all_companies
    AND workspace_id IN (SELECT app.new_own_workspace_ids())
  );
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- Companies, the access to a company and the idempotency keys.

-- company_access.company_id points to the company (the table of module companies; the schema of workspaces does not
-- import it, so the key is here).
ALTER TABLE app.company_access ADD CONSTRAINT company_access_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
-- The companies the user of the transaction (app.user_id) has an active access to. SECURITY DEFINER of app_owner
-- (BYPASSRLS), as app.member_workspace_ids, so the policies of companies and company_access ask it without asking
-- themselves. Without app.user_id: none.
CREATE FUNCTION app.accessible_company_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a.company_id FROM app.company_access AS a
  WHERE a.user_id = nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid
    AND a.revoked_at IS NULL
$$;
--> statement-breakpoint
-- The workspace of a company, for the policy that grants the access to a company just created (nobody sees it yet).
CREATE FUNCTION app.company_workspace_id(company uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.workspace_id FROM app.companies AS c WHERE c.id = company
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.accessible_company_ids() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.company_workspace_id(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.accessible_company_ids() TO app_api, app_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.company_workspace_id(uuid) TO app_api, app_worker;
--> statement-breakpoint
-- Grants: no DELETE on a company or an access (an access is revoked with revoked_at; a company is not deleted); the
-- idempotency keys are only read and written (the queue jobs.cleanup deletes the old ones, below).
GRANT SELECT, INSERT, UPDATE ON app.companies, app.company_access TO app_api, app_worker;
--> statement-breakpoint
GRANT SELECT, INSERT ON app.idempotency_keys TO app_api, app_worker;
--> statement-breakpoint
ALTER TABLE app.companies ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.companies FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.company_access ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.company_access FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.idempotency_keys ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.idempotency_keys FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- companies. app_api sees a company only with an active access of app.user_id, and in a transaction of one company
-- (app.company_id set) only that company; the list of the companies of a workspace reads without app.company_id.
CREATE POLICY companies_select ON app.companies FOR SELECT TO app_api
  USING (
    id IN (SELECT app.accessible_company_ids())
    AND (
      (SELECT nullif(current_setting('app.company_id', true), '')) IS NULL
      OR id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    )
  );
--> statement-breakpoint
-- A member creates a company in his own workspace, as himself.
CREATE POLICY companies_insert ON app.companies FOR INSERT TO app_api
  WITH CHECK (
    created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND workspace_id IN (SELECT app.member_workspace_ids())
  );
--> statement-breakpoint
CREATE POLICY companies_update ON app.companies FOR UPDATE TO app_api
  USING (
    id IN (SELECT app.accessible_company_ids())
    AND id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  )
  WITH CHECK (
    id IN (SELECT app.accessible_company_ids())
    AND id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
-- The worker works on one company per job.
CREATE POLICY companies_worker ON app.companies FOR ALL TO app_worker
  USING (id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid))
  WITH CHECK (id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
-- company_access. A user sees the accesses of the companies he has access to.
CREATE POLICY company_access_select ON app.company_access FOR SELECT TO app_api
  USING (company_id IN (SELECT app.accessible_company_ids()));
--> statement-breakpoint
-- The access is granted by the user himself, to a member of the workspace of the company, in a workspace he is a member
-- of (the creator of the company and every member with all companies).
CREATE POLICY company_access_insert ON app.company_access FOR INSERT TO app_api
  WITH CHECK (
    created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND granted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND app.company_workspace_id(company_id) IN (SELECT app.member_workspace_ids())
    AND user_id IN (
      SELECT m.user_id FROM app.workspace_members AS m WHERE m.workspace_id = app.company_workspace_id(company_id)
    )
  );
--> statement-breakpoint
CREATE POLICY company_access_worker ON app.company_access FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
-- idempotency_keys: only the keys of the user of the transaction (a key is unique per user).
CREATE POLICY idempotency_keys_own ON app.idempotency_keys FOR ALL TO app_api, app_worker
  USING (user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid))
  WITH CHECK (user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid));
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.companies
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.company_access
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.idempotency_keys
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The team of a workspace: invitations, accepting one, removing a member.

-- invitations.company_id points to the company of an invitation for its owner (the table of module companies; the
-- schema of workspaces does not import it, so the key is here).
ALTER TABLE app.invitations ADD CONSTRAINT invitations_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
-- The email of the user of the transaction (app.user_id), lower case. SECURITY DEFINER of app_owner (BYPASSRLS), so a
-- policy can ask it without asking the policies of users. Without app.user_id: null.
CREATE FUNCTION app.current_user_email() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT pg_catalog.lower(u.email) FROM app.users AS u
  WHERE u.id = nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid
$$;
--> statement-breakpoint
-- The open (not accepted, not cancelled) invitations for the email of the user of the transaction, of workspaces that
-- are not closed. The expiry is the api's check: it has the clock (common/clock). SECURITY DEFINER of app_owner, as
-- app.member_workspace_ids.
CREATE FUNCTION app.open_invitations_of_current_user() RETURNS SETOF app.invitations
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.* FROM app.invitations AS i JOIN app.workspaces AS w ON w.id = i.workspace_id
  WHERE pg_catalog.lower(i.email) = app.current_user_email()
    AND i.accepted_at IS NULL
    AND i.cancelled_at IS NULL
    AND w.closed_at IS NULL
$$;
--> statement-breakpoint
-- The invitation of a token hash, whoever asks: only the holder of the link knows the hash of its token, and the
-- answer says why the invitation cannot be accepted (used, cancelled, for another email). The closed_at
-- of its workspace comes with it. Without a row: nothing.
CREATE FUNCTION app.invitation_by_token_hash(hash text)
RETURNS TABLE (
  id uuid, workspace_id uuid, email text, role text, company_id uuid, created_by uuid,
  expires_at timestamptz, accepted_at timestamptz, cancelled_at timestamptz, workspace_closed_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.id, i.workspace_id, i.email, i.role, i.company_id, i.created_by, i.expires_at,
         i.accepted_at, i.cancelled_at, w.closed_at
    FROM app.invitations AS i JOIN app.workspaces AS w ON w.id = i.workspace_id
   WHERE i.token_hash = hash
$$;
--> statement-breakpoint
-- The companies of a workspace, for its members only: a new member has no access to them yet, so the policy of
-- companies shows him none (the invitation creates the accesses), and a workspace with a company
-- nobody has an access to is still not empty. Not a member: none.
CREATE FUNCTION app.workspace_company_ids(workspace uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id FROM app.companies AS c
  WHERE c.workspace_id = workspace
    AND workspace IN (SELECT app.member_workspace_ids())
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.current_user_email() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.open_invitations_of_current_user() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.invitation_by_token_hash(text) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.workspace_company_ids(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.current_user_email() TO app_api;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.open_invitations_of_current_user() TO app_api;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.invitation_by_token_hash(text) TO app_api;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.workspace_company_ids(uuid) TO app_api;
--> statement-breakpoint
-- invitations: only the api works with them. No DELETE: an invitation is cancelled. Of a row only the
-- acceptance and the cancellation change: the email, the workspace, the role, the company and the hash of the token
-- stay as they were written.
GRANT SELECT, INSERT ON app.invitations TO app_api;
--> statement-breakpoint
GRANT UPDATE (accepted_at, accepted_by, cancelled_at, cancelled_by, updated_at, version) ON app.invitations TO app_api;
--> statement-breakpoint
ALTER TABLE app.invitations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.invitations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The members of the workspace see its invitations; the invitee sees his open ones and those he accepted.
CREATE POLICY invitations_select ON app.invitations FOR SELECT TO app_api
  USING (
    workspace_id IN (SELECT app.member_workspace_ids())
    OR id IN (SELECT i.id FROM app.open_invitations_of_current_user() AS i)
    OR accepted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
  );
--> statement-breakpoint
-- A member invites into his own workspace, as himself; the company of an invitation for an owner is a company of that
-- workspace.
CREATE POLICY invitations_insert ON app.invitations FOR INSERT TO app_api
  WITH CHECK (
    workspace_id IN (SELECT app.member_workspace_ids())
    AND created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND accepted_at IS NULL
    AND cancelled_at IS NULL
    AND (company_id IS NULL OR app.company_workspace_id(company_id) = workspace_id)
  );
--> statement-breakpoint
-- A member cancels an invitation of his workspace; he cannot mark it as accepted.
CREATE POLICY invitations_update ON app.invitations FOR UPDATE TO app_api
  USING (workspace_id IN (SELECT app.member_workspace_ids()) AND accepted_at IS NULL)
  WITH CHECK (workspace_id IN (SELECT app.member_workspace_ids()) AND accepted_at IS NULL);
--> statement-breakpoint
-- The invitee marks his open invitation as accepted by himself.
CREATE POLICY invitations_update_invitee ON app.invitations FOR UPDATE TO app_api
  USING (id IN (SELECT i.id FROM app.open_invitations_of_current_user() AS i))
  WITH CHECK (
    lower(email) = (SELECT app.current_user_email())
    AND accepted_at IS NOT NULL
    AND accepted_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND cancelled_at IS NULL
  );
--> statement-breakpoint
-- workspace_members: the invitee becomes an accountant with all companies of a workspace that has an open team
-- invitation for his email (the rights of the one who invites).
CREATE POLICY workspace_members_insert_invitee ON app.workspace_members FOR INSERT TO app_api
  WITH CHECK (
    user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND role = 'accountant'
    AND all_companies
    AND workspace_id IN (SELECT i.workspace_id FROM app.open_invitations_of_current_user() AS i WHERE i.role = 'accountant')
  );
--> statement-breakpoint
-- Every member removes another, except the creator of the workspace.
DROP POLICY workspace_members_delete ON app.workspace_members;
--> statement-breakpoint
CREATE POLICY workspace_members_delete ON app.workspace_members FOR DELETE TO app_api, app_worker
  USING (workspace_id IN (SELECT app.member_workspace_ids()) AND role <> 'workspace_owner');
--> statement-breakpoint
-- company_access. The members of the workspace of a company see every access to it and take one away (revoked_at): a
-- removed member loses his accesses. Of an access only the revocation changes, so the user, the company and the role
-- stay as they were written, and a revoked access is never given back (a new one is a new row).
CREATE POLICY company_access_select_member ON app.company_access FOR SELECT TO app_api
  USING (app.company_workspace_id(company_id) IN (SELECT app.member_workspace_ids()));
--> statement-breakpoint
REVOKE UPDATE ON app.company_access FROM app_api, app_worker;
--> statement-breakpoint
GRANT UPDATE (revoked_at, updated_at, version) ON app.company_access TO app_api;
--> statement-breakpoint
CREATE POLICY company_access_update ON app.company_access FOR UPDATE TO app_api
  USING (app.company_workspace_id(company_id) IN (SELECT app.member_workspace_ids()) AND revoked_at IS NULL)
  WITH CHECK (app.company_workspace_id(company_id) IN (SELECT app.member_workspace_ids()) AND revoked_at IS NOT NULL);
--> statement-breakpoint
-- The invitee to the team gets, as granted by the one who invited him, an accountant access to a company of the
-- workspace of his open invitation; the owner of a company gets only the company_owner access to the one company of
-- his invitation.
CREATE POLICY company_access_insert_invitee ON app.company_access FOR INSERT TO app_api
  WITH CHECK (
    user_id = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND created_by = (SELECT nullif(current_setting('app.user_id', true), '')::uuid)
    AND (
      (
        role = 'accountant'
        AND (app.company_workspace_id(company_id), granted_by) IN (
          SELECT i.workspace_id, i.created_by FROM app.open_invitations_of_current_user() AS i WHERE i.role = 'accountant'
        )
      )
      OR (
        role = 'company_owner'
        AND (company_id, granted_by) IN (
          SELECT i.company_id, i.created_by FROM app.open_invitations_of_current_user() AS i WHERE i.role = 'company_owner'
        )
      )
    )
  );
--> statement-breakpoint
-- Who, when and what, for every change of an invitation.
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.invitations
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The background jobs.
-- While the background jobs run in the api process, the api takes them with its own role, app_api. A job has no user,
-- so the policies of a user show it nothing; the policies named *_system give a transaction of the system
-- (app.actor_kind = 'system', set only by Database.withSystemCompanyTx) what the worker's policies give app_worker: the
-- one company of the job (app.company_id). Without both settings: no rows.
CREATE POLICY companies_system_select ON app.companies FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
-- pg-boss owns the schema pgboss and manages it. The schema is created here, because only app_owner may create one;
-- pg-boss creates and migrates its own tables in it at the start of the api, with the role that sends and takes jobs.
CREATE SCHEMA IF NOT EXISTS pgboss;
--> statement-breakpoint
REVOKE ALL ON SCHEMA pgboss FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE, CREATE ON SCHEMA pgboss TO app_api, app_worker;
--> statement-breakpoint
-- The queue jobs.cleanup: deletes the idempotency keys older than `older_than` (7 days) and returns
-- how many. SECURITY DEFINER of app_owner: the policy of the table shows a role only the keys of its own user, and
-- app_api and app_worker have no DELETE on it.
CREATE FUNCTION app.delete_idempotency_keys_before(older_than timestamptz) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  deleted integer;
BEGIN
  IF older_than IS NULL THEN
    RAISE EXCEPTION 'app.delete_idempotency_keys_before: older_than is required';
  END IF;
  DELETE FROM app.idempotency_keys AS k WHERE k.created_at < older_than;
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.delete_idempotency_keys_before(timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.delete_idempotency_keys_before(timestamptz) TO app_api, app_worker;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The bank accounts of a company.
-- An account is removed while no record uses it. The worker only reads them.
GRANT SELECT, INSERT, UPDATE, DELETE ON app.bank_accounts TO app_api;
--> statement-breakpoint
GRANT SELECT ON app.bank_accounts TO app_worker;
--> statement-breakpoint
ALTER TABLE app.bank_accounts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.bank_accounts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- app_api reads and writes the rows of one company only: the company of the transaction (app.company_id), and only
-- with an active access of app.user_id to it. Without the settings: no rows.
CREATE POLICY bank_accounts_company ON app.bank_accounts FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
-- The worker works on one company per job.
CREATE POLICY bank_accounts_worker ON app.bank_accounts FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
-- Who added, changed and removed an account and which fields.
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.bank_accounts
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The long operations (common/jobs).

-- operations.company_id points to the company (the table of module companies; the schema of common/jobs does not import
-- it, so the key is here).
ALTER TABLE app.operations ADD CONSTRAINT operations_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
GRANT SELECT ON app.operations TO app_api, app_worker;
--> statement-breakpoint
ALTER TABLE app.operations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.operations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- A company never changes its workspace, whoever asks.
CREATE FUNCTION app.companies_workspace_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
    RAISE EXCEPTION 'app.companies: a company does not change its workspace'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.companies_workspace_guard() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER workspace_guard BEFORE UPDATE OF workspace_id ON app.companies
  FOR EACH ROW EXECUTE FUNCTION app.companies_workspace_guard();
--> statement-breakpoint
-- A user reads the operations of one company (app.company_id), only with an active access to it; the worker and a
-- transaction of the system read those of the company of their job.
CREATE POLICY operations_select ON app.operations FOR SELECT TO app_api
  USING (
    company_id IN (SELECT app.accessible_company_ids())
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY operations_worker ON app.operations FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY operations_system ON app.operations FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.operations
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
GRANT INSERT, UPDATE ON app.operations TO app_api, app_worker;
--> statement-breakpoint
-- The writes of operations. A user makes an operation of the one company of the transaction, with an active access
-- to it; the system and app_worker make and end the operations of the one company of their job.
CREATE POLICY operations_company_insert ON app.operations FOR INSERT TO app_api
  WITH CHECK (
    company_id IN (SELECT app.accessible_company_ids())
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY operations_system_insert ON app.operations FOR INSERT TO app_api
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY operations_system_update ON app.operations FOR UPDATE TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  )
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY operations_worker_insert ON app.operations FOR INSERT TO app_worker
  WITH CHECK (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY operations_worker_update ON app.operations FOR UPDATE TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid))
  WITH CHECK (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The counterparties of a company.

-- Every counterparty belongs to a company; its IBANs and checks point to it by (company_id, id).
ALTER TABLE app.counterparties ADD CONSTRAINT counterparties_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
-- The order of the list: by name, the Cyrillic alphabet first, then the Latin one, as the rules of ICU for
-- Bulgarian give it (`compareCounterpartyNames` of packages/shared compares by the same locale). The index serves the
-- order and the cursor of the pages within one company; `q` is matched on the rows of that company.
CREATE COLLATION app.bg (provider = icu, locale = 'bg');
--> statement-breakpoint
CREATE INDEX counterparties_company_id_name_idx ON app.counterparties (company_id, (name COLLATE app.bg), id);
--> statement-breakpoint
-- Grants. A counterparty is not deleted (no route; one used by a document stays); the IBANs of a counterparty are
-- its current list, so a change deletes the ones taken out; a check in VIES is only added and never changed or
-- deleted, it is the evidence for the documents of the company. The worker reads them.
GRANT SELECT, INSERT, UPDATE ON app.counterparties TO app_api;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON app.counterparty_ibans TO app_api;
--> statement-breakpoint
GRANT SELECT, INSERT ON app.vies_checks TO app_api;
--> statement-breakpoint
GRANT SELECT ON app.counterparties, app.counterparty_ibans, app.vies_checks TO app_worker;
--> statement-breakpoint
ALTER TABLE app.counterparties ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.counterparties FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.counterparty_ibans ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.counterparty_ibans FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.vies_checks ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.vies_checks FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- app_api reads and writes the rows of one company only: the company of the transaction (app.company_id), and only with
-- an active access of app.user_id to it. Without the settings: no rows.
CREATE POLICY counterparties_company ON app.counterparties FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY counterparty_ibans_company ON app.counterparty_ibans FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY vies_checks_company ON app.vies_checks FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
-- The worker works on one company per job.
CREATE POLICY counterparties_worker ON app.counterparties FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY counterparty_ibans_worker ON app.counterparty_ibans FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY vies_checks_worker ON app.vies_checks FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
-- The name of who changed a record of the company of the transaction, for the "кой и кога" of a 409 VERSION_CONFLICT
-- (read by `workspacesQueries.userName`, module workspaces owns users). RLS shows app_api a user only within the
-- workspaces of the reader, and the one who changed the record may have left them (a removed member); his access to
-- the company stays (revoked_at), so the name of a user with an access, now or
-- before, to the company is given to a reader with an access to it now. SECURITY DEFINER of app_owner; null otherwise.
CREATE FUNCTION app.company_user_name(target uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT u.full_name FROM app.users AS u
  WHERE u.id = target
    AND nullif(pg_catalog.current_setting('app.company_id', true), '')::uuid IN (SELECT app.accessible_company_ids())
    AND EXISTS (
      SELECT 1 FROM app.company_access AS a
      WHERE a.user_id = u.id
        AND a.company_id = nullif(pg_catalog.current_setting('app.company_id', true), '')::uuid
    )
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.company_user_name(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.company_user_name(uuid) TO app_api;
--> statement-breakpoint
-- Who created and changed a counterparty, its IBANs and its checks in VIES, when, and which fields.
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.counterparties
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.counterparty_ibans
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.vies_checks
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The number sequences of a company and the numbers they know (ADR-0001).

-- Every sequence belongs to a company; its numbers point to it by (company_id, id).
ALTER TABLE app.number_sequences ADD CONSTRAINT number_sequences_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
-- Grants. A sequence is made and its counter raised, never deleted. A number is added and never deleted:
-- app_api has no DELETE on issued_numbers, and no UPDATE until the task that voids a document needs it.
-- The worker reads them (the PDF of an issued document).
GRANT SELECT, INSERT, UPDATE ON app.number_sequences TO app_api;
--> statement-breakpoint
GRANT SELECT, INSERT ON app.issued_numbers TO app_api;
--> statement-breakpoint
GRANT SELECT ON app.number_sequences, app.issued_numbers TO app_worker;
--> statement-breakpoint
ALTER TABLE app.number_sequences ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.number_sequences FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.issued_numbers ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.issued_numbers FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- app_api reads and writes the rows of one company only: the company of the transaction (app.company_id), and only with
-- an active access of app.user_id to it. Without the settings: no rows.
CREATE POLICY number_sequences_company ON app.number_sequences FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY issued_numbers_company ON app.issued_numbers FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
-- The worker works on one company per job.
CREATE POLICY number_sequences_worker ON app.number_sequences FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY issued_numbers_worker ON app.issued_numbers FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
-- A number is never deleted, whoever asks: a number
-- that is gone could be issued a second time. Per statement, so it refuses also a role RLS shows no rows to.
CREATE FUNCTION app.issued_numbers_no_delete() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'app.issued_numbers: a number of a sequence is never deleted'
    USING ERRCODE = 'restrict_violation';
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.issued_numbers_no_delete() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER no_delete BEFORE DELETE ON app.issued_numbers
  FOR EACH STATEMENT EXECUTE FUNCTION app.issued_numbers_no_delete();
--> statement-breakpoint
-- Who set the start number of a sequence and who took or added a number, when, and which fields.
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.number_sequences
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.issued_numbers
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The products of a company.

-- Every product belongs to a company.
ALTER TABLE app.products ADD CONSTRAINT products_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
-- Grants. A product is not deleted (no route; a product is stopped with is_active), so app_api
-- has no DELETE. No job reads the products yet, so app_worker has no right on the table.
GRANT SELECT, INSERT, UPDATE ON app.products TO app_api;
--> statement-breakpoint
ALTER TABLE app.products ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.products FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- app_api reads and writes the rows of one company only: the company of the transaction (app.company_id), and only with
-- an active access of app.user_id to it. Without the settings: no rows.
CREATE POLICY products_company ON app.products FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
-- Who created and changed a product, when, and which fields.
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.products
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The files of a company.

-- Every file belongs to a company.
ALTER TABLE app.files ADD CONSTRAINT files_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
-- Grants. A file is never changed and never deleted (the files of issued documents are kept), so app_api may only
-- read and add. No job reads the files yet, so app_worker has no right on the table.
GRANT SELECT, INSERT ON app.files TO app_api;
--> statement-breakpoint
ALTER TABLE app.files ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.files FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- app_api reads and adds the rows of one company only: the company of the transaction (app.company_id), and only with
-- an active access of app.user_id to it. Without the settings: no rows.
CREATE POLICY files_company ON app.files FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
-- Who stored a file, when and for which company.
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.files
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The reference data of the sales.
-- The VAT treatments.
CALL app.make_reference_table('vat_treatments');
--> statement-breakpoint
-- The kinds of documents with the code of the VAT journals.
CALL app.make_reference_table('document_kinds');
--> statement-breakpoint
-- Version 1 of the kinds of documents (document_kinds, the seven kinds of the
-- sales and the purchases with the code of the column „Вид на документа“ of the VAT journals) and of the VAT treatments
-- of the sales (vat_treatments, eleven rows with the cells of the VAT return), with the fixed ids of
-- packages/db/reference/document_kinds.json and vat_treatments.json. The JSON below is the content of those files;
-- check:reference compares the migrated tables with the files. A later change is a new migration with a new
-- version, never an UPDATE of a value or a DELETE.
INSERT INTO app.document_kinds (id, code, version, valid_from, valid_to, supersedes_id, superseded_by_id, source, approved_by, title, direction, nap_doc_type_code)
SELECT id, code, version, valid_from, valid_to, supersedes_id, superseded_by_id, source, approved_by, title, direction, nap_doc_type_code
FROM pg_catalog.jsonb_populate_recordset(NULL::app.document_kinds, $json$[
  {"id":"019b5c10-0000-7000-8000-000000000001","code":"invoice","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"ППЗДДС, чл. 113 и Приложение № 12 (колона „Вид на документа“ на дневниците)","approved_by":null,"title":"Фактура","direction":"both","nap_doc_type_code":"01"},
  {"id":"019b5c10-0000-7000-8000-000000000002","code":"debit_note","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"ППЗДДС, чл. 113 и Приложение № 12 (колона „Вид на документа“ на дневниците)","approved_by":null,"title":"Дебитно известие","direction":"both","nap_doc_type_code":"02"},
  {"id":"019b5c10-0000-7000-8000-000000000003","code":"credit_note","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"ППЗДДС, чл. 113 и Приложение № 12 (колона „Вид на документа“ на дневниците)","approved_by":null,"title":"Кредитно известие","direction":"both","nap_doc_type_code":"03"},
  {"id":"019b5c10-0000-7000-8000-000000000004","code":"protocol_117","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"ППЗДДС, чл. 113 и Приложение № 12 (колона „Вид на документа“ на дневниците)","approved_by":null,"title":"Протокол по чл. 117","direction":"outgoing","nap_doc_type_code":"09"},
  {"id":"019b5c10-0000-7000-8000-000000000005","code":"sales_report","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"ППЗДДС, чл. 113 и Приложение № 12 (колона „Вид на документа“ на дневниците)","approved_by":null,"title":"Отчет за продажбите","direction":"outgoing","nap_doc_type_code":"81"},
  {"id":"019b5c10-0000-7000-8000-000000000006","code":"customs_declaration","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"ППЗДДС, чл. 113 и Приложение № 12 (колона „Вид на документа“ на дневниците)","approved_by":null,"title":"Митническа декларация","direction":"incoming","nap_doc_type_code":"07"},
  {"id":"019b5c10-0000-7000-8000-000000000007","code":"other","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"ППЗДДС, чл. 113 и Приложение № 12 (колона „Вид на документа“ на дневниците)","approved_by":null,"title":"Друг документ","direction":"incoming","nap_doc_type_code":"09"}
]$json$::jsonb);
--> statement-breakpoint
INSERT INTO app.vat_treatments (id, code, version, valid_from, valid_to, supersedes_id, superseded_by_id, source, approved_by, title, legal_basis, rate_bp, credit, cells, requires_protocol_117, requires_vat_number, vies_kind, saft_tax_code)
SELECT id, code, version, valid_from, valid_to, supersedes_id, superseded_by_id, source, approved_by, title, legal_basis, rate_bp, credit, cells, requires_protocol_117, requires_vat_number, vies_kind, saft_tax_code
FROM pg_catalog.jsonb_populate_recordset(NULL::app.vat_treatments, $json$[
  {"id":"019b5c11-0000-7000-8000-000000000001","code":"sale_standard_20","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, редове П1 и П2; ЗДДС, чл. 66, ал. 1","approved_by":"Константин, Правила за категориите","title":"20%","legal_basis":null,"rate_bp":2000,"credit":"none","cells":{"base":11,"vat":21},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null},
  {"id":"019b5c11-0000-7000-8000-000000000002","code":"sale_reduced_9","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"ЗДДС, чл. 66, ал. 2; ППЗДДС, Приложение № 13 (кл. 13 и 24)","approved_by":"по закона (ЗДДС чл. 66, ал. 2), чака потвърждение в INV-72","title":"9%","legal_basis":null,"rate_bp":900,"credit":"none","cells":{"base":13,"vat":24},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null},
  {"id":"019b5c11-0000-7000-8000-000000000003","code":"sale_icd_goods","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, ред П3а; ЗДДС, чл. 7 и чл. 53, ал. 1","approved_by":"Константин, Правила за категориите","title":"0%: вътреобщностна доставка на стоки","legal_basis":"чл. 53, ал. 1 във връзка с чл. 7 ЗДДС","rate_bp":0,"credit":"none","cells":{"base":15},"requires_protocol_117":false,"requires_vat_number":true,"vies_kind":"goods","saft_tax_code":null},
  {"id":"019b5c11-0000-7000-8000-000000000004","code":"sale_export_goods","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, ред П4а; ЗДДС, чл. 28","approved_by":"Константин, Правила за категориите","title":"0%: износ на стоки извън ЕС","legal_basis":"чл. 28 ЗДДС","rate_bp":0,"credit":"none","cells":{"base":14},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null},
  {"id":"019b5c11-0000-7000-8000-000000000005","code":"sale_eu_services","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, ред П3б; ЗДДС, чл. 21, ал. 2","approved_by":"Константин, Правила за категориите","title":"Без ДДС: услуга за фирма от ЕС","legal_basis":"чл. 21, ал. 2 ЗДДС, обратно начисляване","rate_bp":null,"credit":"none","cells":{"base":17},"requires_protocol_117":false,"requires_vat_number":true,"vies_kind":"services","saft_tax_code":null},
  {"id":"019b5c11-0000-7000-8000-000000000006","code":"sale_non_eu_services","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, ред П4б; ЗДДС, чл. 21, ал. 2 и чл. 69, ал. 2","approved_by":"Константин, Правила за категориите","title":"Без ДДС: услуга за клиент извън ЕС","legal_basis":"чл. 21, ал. 2 ЗДДС","rate_bp":null,"credit":"none","cells":{"base":18},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null},
  {"id":"019b5c11-0000-7000-8000-000000000007","code":"sale_exempt_housing_rent","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, ред П5; ЗДДС, чл. 45, ал. 4","approved_by":"Константин, Правила за категориите","title":"Освободена: наем на жилище на физическо лице","legal_basis":"чл. 45, ал. 4 ЗДДС","rate_bp":null,"credit":"none","cells":{"base":19},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null},
  {"id":"019b5c11-0000-7000-8000-000000000008","code":"sale_exempt_land_buildings","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, ред П7; ЗДДС, чл. 45, ал. 1 и 3","approved_by":"Константин, Правила за категориите","title":"Освободена: земя и стари сгради","legal_basis":"чл. 45, ал. 1 и 3 ЗДДС","rate_bp":null,"credit":"none","cells":{"base":19},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null},
  {"id":"019b5c11-0000-7000-8000-000000000009","code":"sale_not_registered","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"ЗДДС, чл. 113, ал. 9","approved_by":"по закона (ЗДДС чл. 113, ал. 9), чака потвърждение в INV-72","title":"Без ДДС: фирмата не е регистрирана по ДДС","legal_basis":"чл. 113, ал. 9 ЗДДС","rate_bp":null,"credit":"none","cells":{},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null},
  {"id":"019b5c11-0000-7000-8000-00000000000a","code":"self_supply_goods","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"Правила за категориите (таблицата на Константин), 18.11.2026, редове 15 и 16а; ЗДДС, чл. 6, ал. 3 и чл. 117, ал. 1, т. 3","approved_by":"Константин, Правила за категориите","title":"20%: стока за лични нужди","legal_basis":"чл. 6, ал. 3 ЗДДС","rate_bp":2000,"credit":"none","cells":{"base":11,"vat":23},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null},
  {"id":"019b5c11-0000-7000-8000-00000000000b","code":"self_supply_services","version":1,"valid_from":"2026-01-01","valid_to":null,"supersedes_id":null,"superseded_by_id":null,"source":"ЗДДС, чл. 9, ал. 3 и чл. 117, ал. 1, т. 3; ППЗДДС, Приложение № 13 (кл. 11 и 23)","approved_by":"по закона (ЗДДС чл. 9, ал. 3), чака потвърждение в INV-72","title":"20%: услуга за лични нужди","legal_basis":"чл. 9, ал. 3 ЗДДС","rate_bp":2000,"credit":"none","cells":{"base":11,"vat":23},"requires_protocol_117":false,"requires_vat_number":false,"vies_kind":null,"saft_tax_code":null}
]$json$::jsonb);
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The documents of a company and their lines.

-- Every document belongs to a company; so do its counterparty, its files, its bank account and the user who issued it.
ALTER TABLE app.documents ADD CONSTRAINT documents_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
ALTER TABLE app.documents ADD CONSTRAINT documents_counterparty_fk
  FOREIGN KEY (company_id, counterparty_id) REFERENCES app.counterparties (company_id, id);
--> statement-breakpoint
ALTER TABLE app.documents ADD CONSTRAINT documents_file_id_files_id_fk
  FOREIGN KEY (file_id) REFERENCES app.files (id);
--> statement-breakpoint
ALTER TABLE app.documents ADD CONSTRAINT documents_pdf_file_id_files_id_fk
  FOREIGN KEY (pdf_file_id) REFERENCES app.files (id);
--> statement-breakpoint
ALTER TABLE app.documents ADD CONSTRAINT documents_issued_by_users_id_fk
  FOREIGN KEY (issued_by) REFERENCES app.users (id);
--> statement-breakpoint
-- A bank account that is removed leaves the documents that named it: an issued one keeps the IBAN in its snapshot.
ALTER TABLE app.documents ADD CONSTRAINT documents_bank_account_id_bank_accounts_id_fk
  FOREIGN KEY (bank_account_id) REFERENCES app.bank_accounts (id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE app.document_lines ADD CONSTRAINT document_lines_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
ALTER TABLE app.document_lines ADD CONSTRAINT document_lines_vat_treatment_id_vat_treatments_id_fk
  FOREIGN KEY (vat_treatment_id) REFERENCES app.vat_treatments (id);
--> statement-breakpoint
-- A number of a sequence points to its document.
ALTER TABLE app.issued_numbers ADD CONSTRAINT issued_numbers_document_fk
  FOREIGN KEY (company_id, document_id) REFERENCES app.documents (company_id, id);
--> statement-breakpoint
-- Grants. A draft is changed and its lines are written again at every save, so app_api has all four on
-- the lines; no route deletes a document, so it has no DELETE on documents. The worker reads both (the PDF).
GRANT SELECT, INSERT, UPDATE ON app.documents TO app_api;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON app.document_lines TO app_api;
--> statement-breakpoint
GRANT SELECT ON app.documents, app.document_lines TO app_worker;
--> statement-breakpoint
ALTER TABLE app.documents ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.documents FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.document_lines ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.document_lines FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- app_api reads and writes the rows of one company only: the company of the transaction (app.company_id), and only with
-- an active access of app.user_id to it. Without the settings: no rows.
CREATE POLICY documents_company ON app.documents FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY document_lines_company ON app.document_lines FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
CREATE POLICY documents_worker ON app.documents FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY document_lines_worker ON app.document_lines FOR SELECT TO app_worker
  USING (company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid));
--> statement-breakpoint
-- The job of the PDF (queue invoicing.pdf) runs in the api process, in a transaction of the system for one company
-- (Database.withSystemCompanyTx): it reads the issued document and its lines, adds the file
-- and writes the file on the document. Without both settings: no rows.
CREATE POLICY documents_system_select ON app.documents FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY documents_system_update ON app.documents FOR UPDATE TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  )
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY document_lines_system_select ON app.document_lines FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY files_system_select ON app.files FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY files_system_insert ON app.files FOR INSERT TO app_api
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
-- An issued document is not changed and not deleted, whoever asks: after „Издай“ its number, dates, snapshots,
-- lines, totals and PDF are locked. What still changes on it: its status (void, posted),
-- what is settled, its accounting month, the bank account that is removed, and its PDF, once, from none.
CREATE FUNCTION app.documents_keep_issued() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  free CONSTANT text[] := ARRAY['status', 'settled_doc_cents', 'accounting_period', 'accounting_period_note',
                                'bank_account_id', 'pdf_file_id', 'updated_at', 'version'];
BEGIN
  IF OLD.issued_at IS NULL THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'app.documents: an issued document is never deleted'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF (pg_catalog.to_jsonb(NEW) - free) IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - free)
     OR (OLD.pdf_file_id IS NOT NULL AND NEW.pdf_file_id IS DISTINCT FROM OLD.pdf_file_id)
     OR (NEW.bank_account_id IS NOT NULL AND NEW.bank_account_id IS DISTINCT FROM OLD.bank_account_id) THEN
    RAISE EXCEPTION 'app.documents: an issued document is not changed'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.documents_keep_issued() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER keep_issued BEFORE UPDATE OR DELETE ON app.documents
  FOR EACH ROW EXECUTE FUNCTION app.documents_keep_issued();
--> statement-breakpoint
-- The lines of an issued document are not added, changed or deleted. At „Издай“ the lines are written first and the
-- document is marked issued after them, in one transaction.
CREATE FUNCTION app.document_lines_keep_issued() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  line app.document_lines;
BEGIN
  line := coalesce(NEW, OLD);
  IF EXISTS (SELECT 1 FROM app.documents d WHERE d.id = line.document_id AND d.issued_at IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM app.documents d WHERE d.id = OLD.document_id AND d.issued_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'app.document_lines: the lines of an issued document are not changed'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN line;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.document_lines_keep_issued() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER keep_issued BEFORE INSERT OR UPDATE OR DELETE ON app.document_lines
  FOR EACH ROW EXECUTE FUNCTION app.document_lines_keep_issued();
--> statement-breakpoint
-- Who made, changed and issued a document, when, and which fields.
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.documents
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.document_lines
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------------------------
-- The search in Latin letters.
-- The text in small letters with the Bulgarian letters in Latin ones, the same as `latinLowerOf` of packages/shared
-- (Закон за транслитерацията: чл. 4 the letters, чл. 5, ал. 2 "ия" at the end of a word is "ia"). The search of the
-- counterparties and of the products compares the terms of `q` with the name in it too, so "dsv" finds
-- "ДСВ Технолоджис" and "konsult" finds "Консултантски услуги". What is not a Bulgarian letter stays as it is.
CREATE FUNCTION app.latin_lower(source text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = '' AS $$
  SELECT pg_catalog.translate(
    pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(
      pg_catalog.replace(pg_catalog.replace(
        pg_catalog.regexp_replace(pg_catalog.lower(source COLLATE app.bg), 'ия(?![[:alpha:]])', 'ia', 'g'),
      'щ', 'sht'), 'ж', 'zh'), 'ц', 'ts'), 'ч', 'ch'), 'ш', 'sh'), 'ю', 'yu'), 'я', 'ya'),
    'абвгдезийклмнопрстуфхъь', 'abvgdeziyklmnoprstufhay')
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.latin_lower(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.latin_lower(text) TO app_api;

