import type { IncomingHttpHeaders } from 'node:http';

// The user of a request, from the checked Supabase JWT: `sub` and `email`.
export interface AuthUser {
  readonly id: string;
  readonly email: string;
}

// The part of the HTTP request the auth guard reads and writes.
export interface AuthRequest {
  readonly headers: IncomingHttpHeaders;
  authUser?: AuthUser;
}
