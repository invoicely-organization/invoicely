-- A company has no chart of accounts, periods, fiscal years, deadlines, tasks, state or findings any more: their tables,
-- the reference tables of the chart template, the deadline rules and the holidays, the sub-account of a bank account,
-- the one refresh of a company in operations, and the functions only the refresh of the companies used.
ALTER TABLE "app"."bank_accounts" DROP CONSTRAINT "bank_accounts_chart_account_id_key";--> statement-breakpoint
ALTER TABLE "app"."bank_accounts" DROP CONSTRAINT "bank_accounts_chart_account_id_chart_accounts_id_fk";--> statement-breakpoint
ALTER TABLE "app"."bank_accounts" DROP COLUMN "chart_account_id";--> statement-breakpoint
DROP INDEX "app"."operations_one_refresh_key";--> statement-breakpoint
DROP FUNCTION app.company_ids_refreshed_on(uuid[], date);--> statement-breakpoint
DROP FUNCTION app.company_ids_for_jobs(uuid);--> statement-breakpoint
DROP FUNCTION app.company_ids_for_jobs();--> statement-breakpoint
DROP TABLE "app"."deadline_rules" CASCADE;--> statement-breakpoint
DROP TABLE "app"."fiscal_years" CASCADE;--> statement-breakpoint
DROP TABLE "app"."holidays" CASCADE;--> statement-breakpoint
DROP TABLE "app"."periods" CASCADE;--> statement-breakpoint
DROP TABLE "app"."chart_accounts" CASCADE;--> statement-breakpoint
DROP TABLE "app"."chart_templates" CASCADE;--> statement-breakpoint
DROP TABLE "app"."findings" CASCADE;--> statement-breakpoint
DROP TABLE "app"."company_states" CASCADE;--> statement-breakpoint
DROP TABLE "app"."deadlines" CASCADE;--> statement-breakpoint
DROP TABLE "app"."tasks" CASCADE;
