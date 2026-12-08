// drizzle-kit: `pnpm --filter @invoicely/db run generate` writes the SQL of a schema change into migrations/; the SQL is
// read in review and committed (ADR-003 §23). RLS, roles, triggers and the audit log are hand-written migrations
// (`drizzle-kit generate --custom`), so src/audit/schema.ts is not given to drizzle-kit (Drizzle cannot say PARTITION BY).
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./src/workspaces/schema.ts', './src/files/schema.ts','./src/periods/schema.ts', './src/chart/schema.ts', './src/companies/schema.ts', './src/counterparties/schema.ts', './src/documents/schema.ts', './src/invoicing/schema.ts', './src/idempotency/schema.ts', './src/checks/schema.ts', './src/tasks/schema.ts', './src/jobs/schema.ts'],
  out: './migrations',
  schemaFilter: ['app'],
});
