CREATE TABLE "app"."findings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"check_code" text NOT NULL,
	"fingerprint" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"period" text,
	"severity" text NOT NULL,
	"source" text NOT NULL,
	"message" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"dismiss_reason" text,
	"ai_extraction_id" uuid,
	CONSTRAINT "findings_severity_check" CHECK ("severity" in ('blocking', 'critical', 'warning', 'info')),
	CONSTRAINT "findings_source_check" CHECK ("source" in ('rule', 'ai')),
	CONSTRAINT "findings_status_check" CHECK ("status" in ('open', 'resolved', 'dismissed', 'auto_closed')),
	CONSTRAINT "findings_period_check" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "findings_ai_severity_check" CHECK ("source" <> 'ai' or "severity" in ('warning', 'info')),
	CONSTRAINT "findings_dismissed_check" CHECK ("status" <> 'dismissed' or (coalesce(length(btrim("dismiss_reason")), 0) > 0 and "resolved_by" is not null and "resolved_at" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "findings_company_id_check_code_fingerprint_key" ON "app"."findings" USING btree ("company_id","check_code","fingerprint") WHERE status = 'open';--> statement-breakpoint
CREATE INDEX "findings_company_id_status_severity_idx" ON "app"."findings" USING btree ("company_id","status","severity");