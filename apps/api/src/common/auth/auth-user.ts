import type { IncomingHttpHeaders } from 'node:http';

// The user of a request, from the checked Supabase JWT: `sub`, `email` and `session_id` (one login of Supabase Auth;
// a refreshed token keeps it; null when the token has none).
export interface AuthUser {
  readonly id: string;
  readonly email: string;
  readonly sessionId: string | null;
}

// The part of the HTTP request the auth guard reads and writes.
export interface AuthRequest {
  readonly headers: IncomingHttpHeaders;
  authUser?: AuthUser;
}
