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
	CONSTRAINT "companies_workspace_id_eik_key" UNIQUE("workspace_id","eik"),
	CONSTRAINT "companies_eik_check" CHECK ("eik" ~ '^[0-9]{9}([0-9]{4})?$'),
	CONSTRAINT "companies_country_check" CHECK ("country" ~ '^[A-Z]{2}$'),
	CONSTRAINT "companies_name_check" CHECK (length("name") between 1 and 200)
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
ALTER TABLE "app"."company_access" ADD CONSTRAINT "company_access_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."companies" ADD CONSTRAINT "companies_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "app"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "company_access_company_id_user_id_key" ON "app"."company_access" USING btree ("company_id","user_id") WHERE revoked_at is null;--> statement-breakpoint
CREATE INDEX "company_access_user_id_company_id_idx" ON "app"."company_access" USING btree ("user_id","company_id");--> statement-breakpoint
CREATE INDEX "companies_workspace_id_idx" ON "app"."companies" USING btree ("workspace_id");