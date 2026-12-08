import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// ADR-001 "2. Слоеве": the Supabase client lives only here and is used only for the login. Vite fills the project
// address and its public key at build time; on staging render.yaml names them.
const url = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

// К9: an answer that never comes counts as "Supabase Auth не отговори".
const REQUEST_TIMEOUT_MS = 15_000;

function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, signal });
}

let client: SupabaseClient | null | undefined;

// null when the build has no Supabase project: then nobody is logged in and the login answers "не работи".
export function supabase(): SupabaseClient | null {
  if (client === undefined) {
    client =
      url === '' || key === ''
        ? null
        : createClient(url, key, {
            auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
            global: { fetch: fetchWithTimeout },
          });
  }
  return client;
}
