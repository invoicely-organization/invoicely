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
	"chart_account_id" uuid NOT NULL,
	"bank_code" text,
	"bank_name" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	CONSTRAINT "bank_accounts_company_id_iban_key" UNIQUE("company_id","iban"),
	CONSTRAINT "bank_accounts_chart_account_id_key" UNIQUE("chart_account_id"),
	CONSTRAINT "bank_accounts_iban_check" CHECK ("iban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
	CONSTRAINT "bank_accounts_currency_check" CHECK ("currency" in ('EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CZK', 'DKK', 'HUF', 'PLN', 'RON', 'SEK', 'NOK', 'ISK', 'TRY', 'AUD', 'CAD', 'CNY', 'HKD', 'NZD', 'SGD', 'KRW', 'ZAR', 'INR', 'BRL', 'MXN', 'ILS', 'IDR', 'MYR', 'PHP', 'THB')),
	CONSTRAINT "bank_accounts_bank_code_check" CHECK ("bank_code" ~ '^[A-Z]{4}$'),
	CONSTRAINT "bank_accounts_bank_name_check" CHECK (length("bank_name") between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "app"."bank_accounts" ADD CONSTRAINT "bank_accounts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "app"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."bank_accounts" ADD CONSTRAINT "bank_accounts_chart_account_id_chart_accounts_id_fk" FOREIGN KEY ("chart_account_id") REFERENCES "app"."chart_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bank_accounts_one_default_idx" ON "app"."bank_accounts" USING btree ("company_id") WHERE "is_default";