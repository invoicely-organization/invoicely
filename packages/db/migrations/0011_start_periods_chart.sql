CREATE TABLE "app"."fiscal_years" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	CONSTRAINT "fiscal_years_company_id_year_key" UNIQUE("company_id","year"),
	CONSTRAINT "fiscal_years_status_check" CHECK ("status" in ('open', 'closed')),
	CONSTRAINT "fiscal_years_dates_check" CHECK ("start_date" <= "end_date" and extract(year from "start_date") = "year" and extract(year from "end_date") = "year")
);
--> statement-breakpoint
CREATE TABLE "app"."periods" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"period" text NOT NULL,
	"locked_at" timestamp with time zone,
	"locked_by" uuid,
	CONSTRAINT "periods_company_id_kind_period_key" UNIQUE("company_id","kind","period"),
	CONSTRAINT "periods_kind_check" CHECK ("kind" in ('accounting', 'vat')),
	CONSTRAINT "periods_period_check" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
CREATE TABLE "app"."chart_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"parent_id" uuid,
	"account_type" text NOT NULL,
	"nap_account_code" text,
	"analytics" text DEFAULT 'none' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_technical" boolean DEFAULT false NOT NULL,
	CONSTRAINT "chart_accounts_company_id_code_key" UNIQUE("company_id","code"),
	CONSTRAINT "chart_accounts_account_type_check" CHECK ("account_type" in ('active', 'passive', 'bifunctional')),
	CONSTRAINT "chart_accounts_analytics_check" CHECK ("analytics" in ('counterparty', 'employee', 'vehicle', 'none')),
	CONSTRAINT "chart_accounts_nap_account_code_check" CHECK ("nap_account_code" ~ '^[0-9]{3,5}$')
);
--> statement-breakpoint
CREATE TABLE "app"."chart_templates" (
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
	"name" text NOT NULL,
	"parent_code" text,
	"account_type" text NOT NULL,
	"nap_account_code" text NOT NULL,
	"analytics" text NOT NULL,
	CONSTRAINT "chart_templates_account_type_check" CHECK ("account_type" in ('active', 'passive', 'bifunctional')),
	CONSTRAINT "chart_templates_analytics_check" CHECK ("analytics" in ('counterparty', 'employee', 'vehicle', 'none')),
	CONSTRAINT "chart_templates_nap_account_code_check" CHECK ("nap_account_code" ~ '^[0-9]{3,5}$')
);
--> statement-breakpoint
ALTER TABLE "app"."companies" ADD COLUMN "registered_on" date;--> statement-breakpoint
CREATE INDEX "chart_accounts_parent_id_idx" ON "app"."chart_accounts" USING btree ("parent_id");--> statement-breakpoint
ALTER TABLE "app"."companies" ADD CONSTRAINT "companies_registered_on_check" CHECK ("registered_on" <= "start_date");