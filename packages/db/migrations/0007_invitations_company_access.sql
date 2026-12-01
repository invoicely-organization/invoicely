CREATE TABLE "app"."company_access" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"granted_by" uuid NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	CONSTRAINT "company_access_role_check" CHECK ("role" in ('accountant', 'company_owner'))
);
--> statement-breakpoint
CREATE TABLE "app"."invitations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"workspace_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"all_companies" boolean NOT NULL,
	"company_id" uuid,
	"token_hash" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	CONSTRAINT "invitations_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "invitations_created_by_idempotency_key_key" UNIQUE("created_by","idempotency_key"),
	CONSTRAINT "invitations_role_check" CHECK ("role" in ('accountant', 'company_owner')),
	CONSTRAINT "invitations_company_check" CHECK (("app"."invitations"."role" = 'company_owner') = ("app"."invitations"."company_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "app"."company_access" ADD CONSTRAINT "company_access_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "app"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."company_access" ADD CONSTRAINT "company_access_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."invitations" ADD CONSTRAINT "invitations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "app"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "company_access_company_id_user_id_active_key" ON "app"."company_access" USING btree ("company_id","user_id") WHERE "app"."company_access"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "company_access_user_id_company_id_idx" ON "app"."company_access" USING btree ("user_id","company_id");--> statement-breakpoint
CREATE INDEX "company_access_workspace_id_idx" ON "app"."company_access" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "invitations_workspace_id_idx" ON "app"."invitations" USING btree ("workspace_id");