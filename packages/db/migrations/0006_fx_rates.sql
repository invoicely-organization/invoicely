-- The rates of exchange (module fx): one row is the rate one source published for one currency and one day, units of
-- the currency for one euro, kept as published. The table is of no company (every company reads the same rates), so it
-- has no company_id and its policies do not look at a company. Only the system writes it (the job fx.rates and the same
-- load asked by a request, both in a transaction of the system); a row is never changed or deleted: app_api and
-- app_worker have SELECT and INSERT only. No audit trigger: a row says itself when it was written and by which
-- source, and nobody acts on it.
CREATE TABLE "app"."fx_rates" (
	"currency" text NOT NULL,
	"rate_date" date NOT NULL,
	"rate" numeric(18, 6) NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fx_rates_pkey" PRIMARY KEY("source","currency","rate_date"),
	CONSTRAINT "fx_rates_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "fx_rates_rate_check" CHECK ("rate" > 0),
	CONSTRAINT "fx_rates_source_check" CHECK ("source" in ('ecb', 'bnb', 'fixed', 'manual'))
);
--> statement-breakpoint
REVOKE ALL ON app.fx_rates FROM PUBLIC;
--> statement-breakpoint
GRANT SELECT, INSERT ON app.fx_rates TO app_api, app_worker;
--> statement-breakpoint
ALTER TABLE app.fx_rates ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.fx_rates FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Every transaction of the api reads the rates: the one of a user and the one of the system.
CREATE POLICY fx_rates_read ON app.fx_rates FOR SELECT TO app_api, app_worker
  USING (
    (SELECT nullif(current_setting('app.user_id', true), '')) IS NOT NULL
    OR (SELECT current_setting('app.actor_kind', true)) = 'system'
  );
--> statement-breakpoint
-- Only the system writes a rate: no request of a user can put one in.
CREATE POLICY fx_rates_system_insert ON app.fx_rates FOR INSERT TO app_api, app_worker
  WITH CHECK ((SELECT current_setting('app.actor_kind', true)) = 'system');
