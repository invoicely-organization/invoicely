import { isAuthApiError } from '@supabase/supabase-js';
import { apiBaseUrl } from '../../config';
import { supabase } from './supabase-client';

export type SignInResult = { kind: 'ok' } | { kind: 'invalid-credentials' } | { kind: 'unavailable' };

// The session survives a reload (К6): supabase-js keeps it in localStorage and refreshes the token.
export async function hasSession(): Promise<boolean> {
  const sb = supabase();
  if (sb === null) return false;
  const { data, error } = await sb.auth.getSession();
  return error === null && data.session !== null;
}

// The access token of the session for the requests to the api (shared/api); null without a session.
export async function accessToken(): Promise<string | null> {
  const sb = supabase();
  if (sb === null) return null;
  const { data, error } = await sb.auth.getSession();
  if (error !== null) return null;
  return data.session?.access_token ?? null;
}

// The email of the logged-in user, for the menu of the avatar in the top bar; null without a session.
export async function sessionEmail(): Promise<string | null> {
  const sb = supabase();
  if (sb === null) return null;
  const { data, error } = await sb.auth.getSession();
  if (error !== null) return null;
  return data.session?.user.email ?? null;
}

// К3: a wrong password and an unknown email give the same answer. К9: no answer, a network error or a 5xx from
// Supabase Auth is "unavailable", never "wrong credentials".
export async function signIn(email: string, password: string): Promise<SignInResult> {
  const sb = supabase();
  if (sb === null) return { kind: 'unavailable' };
  try {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error === null) {
      openApiSession(data.session?.access_token);
      return { kind: 'ok' };
    }
    if (error.code === 'invalid_credentials' || (isAuthApiError(error) && error.status === 400)) {
      return { kind: 'invalid-credentials' };
    }
    return { kind: 'unavailable' };
  } catch {
    return { kind: 'unavailable' };
  }
}

// The first request of a new session to the api writes the login into the audit (INV-76 К16). The login itself is in
// Supabase Auth, so right after it the web asks GET /api/v1/me once. It does not wait for the answer: the login never
// depends on the api.
function openApiSession(accessToken: string | undefined): void {
  if (accessToken === undefined) return;
  fetch(`${apiBaseUrl}/api/v1/me`, { headers: { Authorization: `Bearer ${accessToken}` } }).catch(() => undefined);
}

// К7: scope "local" removes the session from this browser before the request to Supabase, so "Изход" never depends on
// the network.
export async function signOut(): Promise<void> {
  const sb = supabase();
  if (sb === null) return;
  try {
    await sb.auth.signOut({ scope: 'local' });
  } catch {
    // The local session is already gone; the server revokes the refresh token when it can.
  }
}

// ADR-001 "11.": back to the same address after login, but only to an address of this app (no open redirect).
export function safeReturnPath(path: string | undefined): string {
  if (path === undefined || !path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return '/';
  if (path === '/login' || path.startsWith('/login?') || path.startsWith('/login#')) return '/';
  return path;
}
