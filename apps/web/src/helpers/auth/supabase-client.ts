import { AuthClient } from '@supabase/auth-js';

// ADR-001 "2. Папки", правило 9, and "15. Производителност": of Supabase only the login is in the browser, so only its
// auth client (@supabase/auth-js) is in the build; the database, the files and the channels are reached through the api.
// Vite fills the project address and its public key at build time; on staging render.yaml names them.
const url = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

// К9: an answer that never comes counts as "Supabase Auth не отговори".
const REQUEST_TIMEOUT_MS = 15_000;

function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, signal });
}

// Where the session is kept in the browser: the key the whole Supabase client gave it ("sb-<the first label of the
// host>-auth-token"), so a session of before this change is still there after it.
function storageKey(projectUrl: string): string {
  return `sb-${new URL(projectUrl).hostname.split('.')[0] ?? ''}-auth-token`;
}

/** The auth client of the Supabase project; its methods are those of `supabase.auth`. */
export interface Supabase {
  readonly auth: InstanceType<typeof AuthClient>;
}

let client: Supabase | null | undefined;

// null when the build has no Supabase project: then nobody is logged in and the login answers "не работи".
export function supabase(): Supabase | null {
  if (client === undefined) {
    client =
      url === '' || key === ''
        ? null
        : {
            auth: new AuthClient({
              url: `${url.replace(/\/+$/, '')}/auth/v1`,
              headers: { Authorization: `Bearer ${key}`, apikey: key },
              storageKey: storageKey(url),
              persistSession: true,
              autoRefreshToken: true,
              detectSessionInUrl: false,
              fetch: fetchWithTimeout,
            }),
          };
  }
  return client;
}
