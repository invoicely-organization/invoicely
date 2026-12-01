CREATE TABLE "app"."company_states" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"refreshed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."deadlines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"company_id" uuid NOT NULL,
	"rule_code" text NOT NULL,
	"deadline_rule_id" uuid NOT NULL,
	"period" text NOT NULL,
	"due_date" date NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	CONSTRAINT "deadlines_company_id_rule_code_period_key" UNIQUE("company_id","rule_code","period"),
	CONSTRAINT "deadlines_status_check" CHECK ("status" in ('open', 'submitted', 'dropped')),
	CONSTRAINT "deadlines_period_check" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
CREATE TABLE "app"."tasks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"period" text,
	"title" text,
	"due_date" date,
	"priority" text NOT NULL,
	"severity" text,
	"check_code" text,
	"status" text DEFAULT 'open' NOT NULL,
	"finding_id" uuid,
	"deadline_id" uuid,
	"closed_reason" text,
	"closed_at" timestamp with time zone,
	CONSTRAINT "tasks_kind_check" CHECK ("kind" in ('deadline', 'finding')),
	CONSTRAINT "tasks_priority_check" CHECK ("priority" in ('high', 'medium', 'low')),
	CONSTRAINT "tasks_status_check" CHECK ("status" in ('open', 'closed')),
	CONSTRAINT "tasks_severity_check" CHECK ("severity" in ('blocking', 'critical', 'warning', 'info')),
	CONSTRAINT "tasks_closed_reason_check" CHECK ("closed_reason" in ('cause_gone', 'submitted')),
	CONSTRAINT "tasks_period_check" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "tasks_one_cause_check" CHECK (("kind" = 'deadline' and "deadline_id" is not null and "finding_id" is null) or ("kind" = 'finding' and "finding_id" is not null and "deadline_id" is null)),
	CONSTRAINT "tasks_closed_check" CHECK (("status" = 'open') = ("closed_reason" is null and "closed_at" is null))
);
--> statement-breakpoint
CREATE TABLE "app"."operations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"progress" jsonb,
	"result" jsonb,
	"error" jsonb,
	"requested_by" uuid,
	"finished_at" timestamp with time zone,
	CONSTRAINT "operations_status_check" CHECK ("status" in ('queued', 'running', 'succeeded', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "app"."companies" ADD COLUMN "vat_deregistered_at" date;--> statement-breakpoint
ALTER TABLE "app"."companies" ADD COLUMN "settings" jsonb DEFAULT '{"hasEmployees":true}'::jsonb NOT NULL;--> statement-breakpoint
CREATE INDEX "deadlines_company_id_due_date_idx" ON "app"."deadlines" USING btree ("company_id","due_date");--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_deadline_id_open_key" ON "app"."tasks" USING btree ("deadline_id") WHERE status = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_finding_id_open_key" ON "app"."tasks" USING btree ("finding_id") WHERE status = 'open';--> statement-breakpoint
CREATE INDEX "tasks_company_id_status_idx" ON "app"."tasks" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "operations_company_id_created_at_idx" ON "app"."operations" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "operations_one_refresh_key" ON "app"."operations" USING btree ("company_id") WHERE kind = 'tasks.refresh' and status in ('queued', 'running');--> statement-breakpoint
ALTER TABLE "app"."companies" ADD CONSTRAINT "companies_settings_check" CHECK (jsonb_typeof("settings" -> 'hasEmployees') = 'boolean');--> statement-breakpoint
ALTER TABLE "app"."companies" ADD CONSTRAINT "companies_vat_deregistered_at_check" CHECK ("vat_deregistered_at" is null or "vat_deregistered_at" >= "vat_registered_from");