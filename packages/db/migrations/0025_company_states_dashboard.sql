ALTER TABLE "app"."company_states" ADD COLUMN "state" text DEFAULT 'green' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."company_states" ADD COLUMN "next_action_kind" text;--> statement-breakpoint
ALTER TABLE "app"."company_states" ADD COLUMN "next_action_period" text;--> statement-breakpoint
ALTER TABLE "app"."company_states" ADD COLUMN "next_due_date" date;--> statement-breakpoint
ALTER TABLE "app"."company_states" ADD COLUMN "blocking_findings" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."company_states" ADD COLUMN "critical_findings" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."company_states" ADD COLUMN "warning_findings" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."company_states" ADD COLUMN "documents_to_review" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."company_states" ADD CONSTRAINT "company_states_state_check" CHECK ("state" in ('red', 'yellow', 'green'));--> statement-breakpoint
ALTER TABLE "app"."company_states" ADD CONSTRAINT "company_states_next_action_kind_check" CHECK ("next_action_kind" in ('vat_return', 'nra_forms_1_6', 'findings', 'documents_review'));--> statement-breakpoint
ALTER TABLE "app"."company_states" ADD CONSTRAINT "company_states_next_action_period_check" CHECK ("next_action_period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');--> statement-breakpoint
ALTER TABLE "app"."company_states" ADD CONSTRAINT "company_states_counts_check" CHECK ("blocking_findings" >= 0 and "critical_findings" >= 0 and "warning_findings" >= 0 and "documents_to_review" >= 0);