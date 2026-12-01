import { isAuthApiError } from '@supabase/supabase-js';
import { forgetSessionChoices } from './session-choice';
import { supabase } from './supabase-client';

export type SignInResult =
  | { kind: 'ok' }
  | { kind: 'invalid-credentials' }
  | { kind: 'email-not-confirmed' }
  | { kind: 'unavailable' };

export type SignUpResult = { kind: 'sent' } | { kind: 'unavailable' };

// INV-80: the registration through Supabase Auth, which sends the letter for the confirmation. The name goes into the
// user's metadata (`full_name`); the api makes it the name of the new workspace. An email that already has an account
// gets the same answer as a new one (К8): Supabase Auth does not tell, and neither do we.
// `returnTo` (a path of this app, INV-85: the link of an invitation) is where the login after the confirmation leads.
export async function signUp(fullName: string, email: string, password: string, returnTo?: string): Promise<SignUpResult> {
  const sb = supabase();
  if (sb === null) return { kind: 'unavailable' };
  const back = safeReturnPath(returnTo);
  const redirect = back === '/' ? '/login' : `/login?redirect=${encodeURIComponent(back)}`;
  try {
    const { error } = await sb.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName }, emailRedirectTo: `${window.location.origin}${redirect}` },
    });
    return error === null ? { kind: 'sent' } : { kind: 'unavailable' };
  } catch {
    return { kind: 'unavailable' };
  }
}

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
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error === null) {
      // A new session remembers nothing of the one before it (INV-211 К5).
      forgetSessionChoices();
      return { kind: 'ok' };
    }
    // INV-80 К3: the email of the registration is not confirmed yet.
    if (error.code === 'email_not_confirmed') return { kind: 'email-not-confirmed' };
    if (error.code === 'invalid_credentials' || (isAuthApiError(error) && error.status === 400)) {
      return { kind: 'invalid-credentials' };
    }
    return { kind: 'unavailable' };
  } catch {
    return { kind: 'unavailable' };
  }
}

// К7: scope "local" removes the session from this browser before the request to Supabase, so "Изход" never depends on
// the network.
export async function signOut(): Promise<void> {
  // INV-211 К5: what the session chose ends with it.
  forgetSessionChoices();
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
