CREATE TABLE "app"."deadline_rules" (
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
	"formula" jsonb NOT NULL,
	"applies_to" text NOT NULL,
	CONSTRAINT "deadline_rules_applies_to_check" CHECK ("applies_to" in ('vat_registered', 'employer', 'all_companies')),
	CONSTRAINT "deadline_rules_formula_check" CHECK (jsonb_typeof("formula") = 'object')
);
--> statement-breakpoint
CREATE TABLE "app"."holidays" (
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
	"date" date NOT NULL,
	"title" text NOT NULL,
	CONSTRAINT "holidays_code_check" CHECK ("code" = to_char("date", 'YYYY-MM-DD'))
);
