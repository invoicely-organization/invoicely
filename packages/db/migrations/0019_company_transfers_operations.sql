CREATE TABLE "app"."company_transfers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" uuid,
	"company_id" uuid NOT NULL,
	"from_workspace_id" uuid NOT NULL,
	"to_workspace_id" uuid NOT NULL,
	"to_email" text NOT NULL,
	"requested_by" uuid NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	"accepted_by" uuid,
	"accepted_at" timestamp with time zone,
	"status" text DEFAULT 'pending' NOT NULL,
	CONSTRAINT "company_transfers_status_check" CHECK ("status" in ('pending', 'accepted', 'declined', 'cancelled')),
	CONSTRAINT "company_transfers_other_workspace_check" CHECK ("from_workspace_id" <> "to_workspace_id"),
	CONSTRAINT "company_transfers_to_email_check" CHECK (length("to_email") between 3 and 254),
	CONSTRAINT "company_transfers_accepted_check" CHECK (("status" = 'accepted') = ("accepted_by" is not null and "accepted_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "app"."operations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"requested_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"progress" jsonb,
	"result" jsonb,
	"error" jsonb,
	"finished_at" timestamp with time zone,
	CONSTRAINT "operations_status_check" CHECK ("status" in ('queued', 'running', 'succeeded', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "app"."company_transfers" ADD CONSTRAINT "company_transfers_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "app"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."company_transfers" ADD CONSTRAINT "company_transfers_from_workspace_id_workspaces_id_fk" FOREIGN KEY ("from_workspace_id") REFERENCES "app"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."company_transfers" ADD CONSTRAINT "company_transfers_to_workspace_id_workspaces_id_fk" FOREIGN KEY ("to_workspace_id") REFERENCES "app"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."company_transfers" ADD CONSTRAINT "company_transfers_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."company_transfers" ADD CONSTRAINT "company_transfers_accepted_by_users_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "company_transfers_company_id_pending_key" ON "app"."company_transfers" USING btree ("company_id") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "company_transfers_company_id_idx" ON "app"."company_transfers" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "company_transfers_to_workspace_id_status_idx" ON "app"."company_transfers" USING btree ("to_workspace_id","status");--> statement-breakpoint
CREATE INDEX "operations_company_id_status_idx" ON "app"."operations" USING btree ("company_id","status");