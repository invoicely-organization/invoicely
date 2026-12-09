import { z } from 'zod';
import { CHECKS_DEBOUNCE_SECONDS, JOBS_POLLING_SECONDS } from '../jobs/queues.js';

// The configuration the api needs to start, checked with zod at start; a missing or wrong variable stops the process
// (ADR-002 "11. Правила за кода"). The two database secrets come from Render (render.yaml, sync: false; README):
// MIGRATIONS_DATABASE_URL is the role app_owner, for the migrations; DATABASE_URL is the role app_api, for requests.
// Both go through the session pooler of Supabase, port 5432 (ADR-013 "Връзката към базата").
const databaseUrl = z
  .string({ error: 'is missing' })
  .trim()
  .min(1, { error: 'is missing' })
  .refine((v) => /^postgres(ql)?:\/\//.test(v), { error: 'is not a postgresql:// address' });

// The deployed commit (INV-98): Render sets RENDER_GIT_COMMIT itself; locally and in CI it is missing, so "unknown".
const commit = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? 'unknown' : v.trim()));

// The REST service of VIES of the European Commission.
export const DEFAULT_VIES_URL = 'https://ec.europa.eu/taxation_customs/vies';

// A setting that is a text or is not there: an empty one is not there.
const optionalText = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? null : v.trim()));

// Where the files of the companies are kept (INV-125, FILES_DRIVER).
export const FILES_DRIVERS = ['supabase', 'local'] as const;

const schema = z.object({
  MIGRATIONS_DATABASE_URL: databaseUrl,
  DATABASE_URL: databaseUrl,
  RENDER_GIT_COMMIT: commit,
  // INV-94 К11: the setting of the local E2E stack (tools/e2e). Only "true" turns it on; staging and production never
  // set it, and no request can change it.
  INVOICELY_TEST_STACK: z.enum(['true', 'false'], { error: 'must be "true" or "false"' }).optional(),
  // The address of the web (render.yaml on staging; the E2E stack sets it; locally Vite of `pnpm dev`): CORS and the
  // links of the invitations (INV-85).
  WEB_ORIGIN: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === '' ? DEFAULT_WEB_ORIGIN : v.trim().replace(/\/+$/, ''))),
  // INV-82: the base address of VIES (common/registry); the E2E stack gives its fake one. Without it: the real VIES.
  VIES_URL: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === '' ? DEFAULT_VIES_URL : v.trim()))
    .refine((v) => /^https?:\/\//.test(v), { error: 'is not an http(s):// address' }),
  // INV-84: whether this process takes the background jobs (ADR-002 §6; ADR-013 "В разработката"). Until the worker is
  // a process of its own the api is the only one that can take them, so without the variable they are on; the api that
  // runs next to a worker gets "false". Sending a job does not depend on it.
  JOBS_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === '' ? 'true' : v.trim()))
    .refine((v) => v === 'true' || v === 'false', { error: 'must be "true" or "false"' }),
  // INV-84: how many seconds after a change checks.run starts (ADR-002 §6 правило 5: 30). Only the test runs give a
  // shorter one (tools/e2e/stack.mjs, e2e/jobs-process.test.mjs), so a scenario does not wait 30 s at every step; staging
  // and production do not set it.
  CHECKS_DEBOUNCE_SECONDS: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === '' ? CHECKS_DEBOUNCE_SECONDS : Number(v.trim())))
    .pipe(
      z
        .int({ error: 'must be a whole number of seconds' })
        .min(1, { error: 'must be 1 to 300 seconds' })
        .max(300, { error: 'must be 1 to 300 seconds' }),
    ),
  // INV-86: how often a worker asks for jobs, in seconds (pg-boss's default 2). Only the test runs give a shorter one
  // (tools/e2e/stack.mjs), so the scenarios do not wait behind the jobs of the many companies they make; staging and
  // production do not set it.
  JOBS_POLLING_SECONDS: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === '' ? JOBS_POLLING_SECONDS : Number(v.trim())))
    .pipe(
      z
        .number({ error: 'must be a number of seconds' })
        .min(0.5, { error: 'must be 0.5 to 60 seconds' })
        .max(60, { error: 'must be 0.5 to 60 seconds' }),
    ),
  // INV-221 т. 6: how many connections to the database the api keeps open while it runs, so a request after a pause
  // does not pay for a new one (the session pooler of Supabase, ADR-013). 0 lets the pool close them all, as before.
  DATABASE_POOL_MIN: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === '' ? DATABASE_POOL_MIN : Number(v.trim())))
    .pipe(z.int({ error: 'must be a whole number, 0 to 5' }).min(0, { error: 'must be 0 to 5' }).max(5, { error: 'must be 0 to 5' })),
  // INV-125: where the files are kept. `supabase` (without the variable) is the private bucket of Supabase Storage;
  // `local` is a folder on the disk, for the tests and the local E2E stack, which has no Storage.
  FILES_DRIVER: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === '' ? 'supabase' : v.trim()))
    .pipe(z.enum(FILES_DRIVERS, { error: 'must be "supabase" or "local"' })),
  // The folder of the files with FILES_DRIVER=local; the start stops without it (`readConfig`).
  FILES_LOCAL_DIR: optionalText,
  // The address of the Supabase project (common/auth reads it for the login; Storage is under it) and its secret key,
  // the access of the api to Storage with FILES_DRIVER=supabase. Both are optional here: without the key the api starts
  // and works, and only the store and the download of a file answer 503 STORAGE_NOT_CONFIGURED (INV-125 К7), so staging
  // does not stop while the key is not in Render.
  SUPABASE_URL: optionalText,
  SUPABASE_SECRET_KEY: optionalText,
});

// The connections the pool of the api keeps open (DATABASE_POOL_MIN).
export const DATABASE_POOL_MIN = 1;

// The web of `pnpm dev`.
export const DEFAULT_WEB_ORIGIN = 'http://localhost:5173';

// The settings of the files (INV-125). The secret key is never logged.
export type FilesConfig =
  | { readonly driver: 'local'; readonly localDir: string }
  | { readonly driver: 'supabase'; readonly supabaseUrl: string | null; readonly secretKey: string | null };

export interface AppConfig {
  readonly migrationsDatabaseUrl: string;
  readonly databaseUrl: string;
  /** The commit the api runs, from RENDER_GIT_COMMIT, or "unknown". GET /health shows it. */
  readonly commit: string;
  // The api runs in the local E2E stack: the test clock and its test-only routes (common/clock).
  readonly testStack: boolean;
  // The address of the web, without a trailing slash.
  readonly webOrigin: string;
  // The base address of VIES (INV-82).
  readonly viesUrl: string;
  // This process takes the background jobs (INV-84, JOBS_ENABLED).
  readonly jobsEnabled: boolean;
  // checks.run starts this many seconds after a change (INV-84, CHECKS_DEBOUNCE_SECONDS).
  readonly checksDebounceSeconds: number;
  // How often a worker asks for jobs (INV-86, JOBS_POLLING_SECONDS).
  readonly jobsPollingSeconds: number;
  // The connections to the database the api keeps open (INV-221, DATABASE_POOL_MIN).
  readonly databasePoolMin: number;
  // Where the files are kept and the access to them (INV-125).
  readonly files: FilesConfig;
}

// The message names the variables, never their values (they hold passwords).
export class ConfigError extends Error {}

export function readConfig(env: NodeJS.ProcessEnv): AppConfig {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.map(String).join('.')} ${issue.message}`);
    throw new ConfigError(`The configuration is not valid: ${problems.join('; ')}`);
  }
  const { FILES_DRIVER: driver, FILES_LOCAL_DIR: localDir } = result.data;
  if (driver === 'local' && localDir === null) {
    throw new ConfigError('The configuration is not valid: FILES_LOCAL_DIR is missing (FILES_DRIVER is "local")');
  }
  return {
    migrationsDatabaseUrl: result.data.MIGRATIONS_DATABASE_URL,
    databaseUrl: result.data.DATABASE_URL,
    commit: result.data.RENDER_GIT_COMMIT,
    testStack: result.data.INVOICELY_TEST_STACK === 'true',
    webOrigin: result.data.WEB_ORIGIN,
    viesUrl: result.data.VIES_URL,
    jobsEnabled: result.data.JOBS_ENABLED === 'true',
    checksDebounceSeconds: result.data.CHECKS_DEBOUNCE_SECONDS,
    jobsPollingSeconds: result.data.JOBS_POLLING_SECONDS,
    databasePoolMin: result.data.DATABASE_POOL_MIN,
    files:
      driver === 'local' && localDir !== null
        ? { driver, localDir }
        : { driver: 'supabase', supabaseUrl: result.data.SUPABASE_URL, secretKey: result.data.SUPABASE_SECRET_KEY },
  };
}
