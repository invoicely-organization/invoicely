// INV-94: where the scenarios run and the addresses of the stack. The single place that reads the environment.
//
// Contract with the stack (tools/e2e, the implementer's side; the test author decides if it must change):
// `pnpm e2e` starts the local stack and gives Playwright and its workers:
//   E2E_TARGET=local
//   E2E_WEB_URL                     the web built from the code of the PR
//   E2E_API_URL                     the api built from the code of the PR (origin, without /api/v1)
//   E2E_SUPABASE_URL                the local Supabase (Auth through its gateway, e.g. http://127.0.0.1:54321)
//   E2E_SUPABASE_ANON_KEY           the public (anon or publishable) key, from `supabase status -o env` at each run
//   E2E_SUPABASE_SERVICE_ROLE_KEY   the service role (or secret) key, from `supabase status -o env` at each run
//   E2E_DB_URL                      a superuser of the stack's Postgres (bypasses RLS and may SET ROLE app_api)
//   E2E_MAIL_URL                    the local mailbox of Supabase (Mailpit, or Inbucket)
//   E2E_VIES_URL                    the fake VIES; the api of the stack gets the same address in VIES_URL
//   E2E_FILES_DIR                   the folder of the files of the stack (INV-125); its api gets it in FILES_LOCAL_DIR
// `pnpm e2e:staging` gives E2E_TARGET=staging, E2E_WEB_URL and E2E_API_URL (STAGING_WEB_URL and STAGING_API_URL, else
// the addresses of README "Staging"), and passes STAGING_TEST_EMAIL and STAGING_TEST_PASSWORD through.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';

export type Target = 'local' | 'staging';

export const target: Target = process.env.E2E_TARGET === 'staging' ? 'staging' : 'local';
export const isLocal = target === 'local';

// README "Staging": web https://invoicely-web.onrender.com, api https://invoicely-api-maco.onrender.com
const STAGING_WEB_DEFAULT = 'https://invoicely-web.onrender.com';
const STAGING_API_DEFAULT = 'https://invoicely-api-maco.onrender.com';

const trim = (v: string) => v.replace(/\/+$/, '');

function need(name: string): string {
  const v = process.env[name];
  if (v === undefined || v.trim() === '') {
    throw new Error(`${name} is not set: the scenarios run through \`pnpm e2e\` (local stack) or \`pnpm e2e:staging\``);
  }
  return trim(v.trim());
}

function either(names: string[], fallback?: string): string {
  for (const n of names) {
    const v = process.env[n];
    if (v !== undefined && v.trim() !== '') return trim(v.trim());
  }
  if (fallback !== undefined) return fallback;
  return need(names[0] ?? '');
}

export const webUrl = (): string =>
  isLocal ? need('E2E_WEB_URL') : either(['E2E_WEB_URL', 'STAGING_WEB_URL'], STAGING_WEB_DEFAULT);
export const apiUrl = (): string =>
  isLocal ? need('E2E_API_URL') : either(['E2E_API_URL', 'STAGING_API_URL'], STAGING_API_DEFAULT);
export const supabaseUrl = (): string => need('E2E_SUPABASE_URL');
export const anonKey = (): string => need('E2E_SUPABASE_ANON_KEY');
export const serviceKey = (): string => need('E2E_SUPABASE_SERVICE_ROLE_KEY');
export const dbUrl = (): string => need('E2E_DB_URL');
export const mailUrl = (): string => need('E2E_MAIL_URL');
export const viesUrl = (): string => need('E2E_VIES_URL');

// One id per run of `pnpm e2e` when the stack gives it; else one per worker. The emails carry it (the doc: "имейлът
// носи номера на прогона").
export const runId: string = (process.env.E2E_RUN_ID ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 12) ||
  Math.floor(Math.random() * 36 ** 6).toString(36);

// The address of a page of the web: web('/') and web('/c/...').
export const web = (path = '/'): string => `${webUrl()}${path.startsWith('/') ? path : `/${path}`}`;

// The repo root, found from the working directory (Playwright runs from the root, where playwright.config.ts is).
export function repoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = dirname(dir);
    if (up === dir) return process.cwd();
    dir = up;
  }
}

// К7: an address is "in the local stack" when it is one of the stack's services or on this machine.
export function isStackAddress(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return true;
  }
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol)) return true; // data:, blob:, about:, chrome-extension:
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === '127.0.0.1' || host === 'localhost' || host === '::1' || host.endsWith('.localhost')) return true;
  const own = ['E2E_WEB_URL', 'E2E_API_URL', 'E2E_SUPABASE_URL', 'E2E_MAIL_URL', 'E2E_VIES_URL']
    .map((n) => process.env[n])
    .filter((v): v is string => typeof v === 'string' && v !== '')
    .map((v) => {
      try {
        return new URL(v).host;
      } catch {
        return '';
      }
    });
  return own.includes(u.host);
}
