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
ALTER TABLE "app"."counterparty_ibans" ADD CONSTRAINT "counterparty_ibans_counterparty_fk" FOREIGN KEY ("company_id","counterparty_id") REFERENCES "app"."counterparties"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."vies_checks" ADD CONSTRAINT "vies_checks_counterparty_fk" FOREIGN KEY ("company_id","counterparty_id") REFERENCES "app"."counterparties"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "counterparty_ibans_company_id_iban_idx" ON "app"."counterparty_ibans" USING btree ("company_id","iban");--> statement-breakpoint
CREATE INDEX "vies_checks_company_id_counterparty_id_checked_at_idx" ON "app"."vies_checks" USING btree ("company_id","counterparty_id","checked_at");