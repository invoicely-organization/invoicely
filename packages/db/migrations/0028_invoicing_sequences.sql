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
ALTER TABLE "app"."issued_numbers" ADD CONSTRAINT "issued_numbers_sequence_fk" FOREIGN KEY ("company_id","sequence_id") REFERENCES "app"."number_sequences"("company_id","id") ON DELETE no action ON UPDATE no action;