import { z } from 'zod';

// The configuration the api needs to start, checked with zod at start; a missing or wrong variable stops the process
// (ADR-002 "11. Правила за кода"). The two database secrets come from Render (render.yaml, sync: false; README):
// MIGRATIONS_DATABASE_URL is the role app_owner, for the migrations; DATABASE_URL is the role app_api, for requests.
// Both go through the session pooler of Supabase, port 5432 (ADR-013 "Връзката към базата").
const databaseUrl = z
  .string({ error: 'is missing' })
  .trim()
  .min(1, { error: 'is missing' })
  .refine((v) => /^postgres(ql)?:\/\//.test(v), { error: 'is not a postgresql:// address' });

const schema = z.object({
  MIGRATIONS_DATABASE_URL: databaseUrl,
  DATABASE_URL: databaseUrl,
  // INV-94 К11: the setting of the local E2E stack (tools/e2e). Only "true" turns it on; staging and production never
  // set it, and no request can change it.
  INVOICELY_TEST_STACK: z.enum(['true', 'false'], { error: 'must be "true" or "false"' }).optional(),
});

export interface AppConfig {
  readonly migrationsDatabaseUrl: string;
  readonly databaseUrl: string;
  // The api runs in the local E2E stack: the test clock and its test-only routes (common/clock).
  readonly testStack: boolean;
}

// The message names the variables, never their values (they hold passwords).
export class ConfigError extends Error {}

export function readConfig(env: NodeJS.ProcessEnv): AppConfig {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.map(String).join('.')} ${issue.message}`);
    throw new ConfigError(`The configuration is not valid: ${problems.join('; ')}`);
  }
  return {
    migrationsDatabaseUrl: result.data.MIGRATIONS_DATABASE_URL,
    databaseUrl: result.data.DATABASE_URL,
    testStack: result.data.INVOICELY_TEST_STACK === 'true',
  };
}
