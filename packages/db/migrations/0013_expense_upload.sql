-- An uploaded file becomes an expense. The expense keeps the day it was received and the notes of its scan; the pages
-- of its file are kept as images, each a file of its own, for the scan and for the screen.
ALTER TABLE "app"."documents" ADD COLUMN "received_date" date;--> statement-breakpoint
ALTER TABLE "app"."documents" ADD COLUMN "scan_notes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- An expense has no sums until the scan or a person gives them: no sum is not a sum of 0,00. A document the company
-- issues still always has its sums (the default stays, and its service writes them).
ALTER TABLE "app"."documents" ALTER COLUMN "net_cents" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."documents" ALTER COLUMN "vat_cents" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."documents" ALTER COLUMN "gross_cents" DROP NOT NULL;--> statement-breakpoint
-- The key the pages of a file point to (ADR-0005): a page and its file are of one company.
ALTER TABLE "app"."files" ADD CONSTRAINT "files_company_id_id_key" UNIQUE("company_id","id");--> statement-breakpoint
CREATE TABLE "app"."file_pages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"page_number" integer NOT NULL,
	"page_count" integer NOT NULL,
	"image_file_id" uuid NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	CONSTRAINT "file_pages_file_id_page_number_key" UNIQUE("file_id","page_number"),
	CONSTRAINT "file_pages_page_number_check" CHECK ("page_number" between 1 and "page_count"),
	CONSTRAINT "file_pages_size_check" CHECK ("width" > 0 and "height" > 0)
);
--> statement-breakpoint
ALTER TABLE "app"."file_pages" ADD CONSTRAINT "file_pages_file_fk" FOREIGN KEY ("company_id","file_id") REFERENCES "app"."files"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."file_pages" ADD CONSTRAINT "file_pages_image_file_fk" FOREIGN KEY ("company_id","image_file_id") REFERENCES "app"."files"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE app.file_pages ADD CONSTRAINT file_pages_company_id_companies_id_fk
  FOREIGN KEY (company_id) REFERENCES app.companies (id);
--> statement-breakpoint
-- A file that nothing points to may be deleted (an expense that was never confirmed is deleted with its file): the
-- foreign keys of the documents and of the pages refuse the delete of a file that is still used, so the file of an
-- issued document stays. A row of a file is still never changed.
GRANT DELETE ON app.files TO app_api;
--> statement-breakpoint
-- The pages are added once and read; they go only with their file.
GRANT SELECT, INSERT, DELETE ON app.file_pages TO app_api;
--> statement-breakpoint
ALTER TABLE app.file_pages ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE app.file_pages FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- app_api reads and writes the rows of one company only: the company of the transaction (app.company_id), and only with
-- an active access of app.user_id to it. Without the settings: no rows.
CREATE POLICY file_pages_company ON app.file_pages FOR ALL TO app_api
  USING (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  )
  WITH CHECK (
    company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
    AND company_id IN (SELECT app.accessible_company_ids())
  );
--> statement-breakpoint
-- The job of the scan (queue documents.scan) runs in a transaction of the system for one company
-- (Database.withSystemCompanyTx): it reads the pages of the file of an expense and adds them. Without both settings:
-- no rows.
CREATE POLICY file_pages_system_select ON app.file_pages FOR SELECT TO app_api
  USING (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE POLICY file_pages_system_insert ON app.file_pages FOR INSERT TO app_api
  WITH CHECK (
    (SELECT current_setting('app.actor_kind', true)) = 'system'
    AND company_id = (SELECT nullif(current_setting('app.company_id', true), '')::uuid)
  );
--> statement-breakpoint
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON app.file_pages
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
