import { Injectable, Logger } from '@nestjs/common';
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { AuthUser } from './auth-user.js';

// ADR-002 "13. Сигурност": the JWT from Supabase Auth is checked with Supabase's public keys (JWKS). Only asymmetric
// algorithms are accepted, so a token signed with a shared secret (or "none") never passes.
const ALGORITHMS = ['ES256', 'RS256'];
const AUDIENCE = 'authenticated';

export type VerifyResult = { kind: 'user'; user: AuthUser } | { kind: 'invalid' } | { kind: 'unavailable' };

@Injectable()
export class SupabaseJwtVerifier {
  private readonly logger = new Logger(SupabaseJwtVerifier.name);
  private readonly issuer: string | null;
  private readonly keys: JWTVerifyGetKey | null;

  constructor() {
    const base = readSupabaseUrl();
    if (base === null) {
      // Fail closed: without the project address no token can be checked, so every protected route answers 401.
      this.logger.warn('SUPABASE_URL is not set: every protected route answers 401');
      this.issuer = null;
      this.keys = null;
      return;
    }
    this.issuer = `${base}/auth/v1`;
    this.keys = createRemoteJWKSet(new URL(`${this.issuer}/.well-known/jwks.json`));
  }

  async verify(token: string): Promise<VerifyResult> {
    if (this.issuer === null || this.keys === null) return { kind: 'invalid' };
    try {
      const { payload } = await jwtVerify(token, this.keys, {
        issuer: this.issuer,
        audience: AUDIENCE,
        algorithms: ALGORITHMS,
      });
      const email = payload['email'];
      if (typeof payload.sub !== 'string' || payload.sub === '' || typeof email !== 'string') return { kind: 'invalid' };
      const sessionId = payload['session_id'];
      const metadata = payload['user_metadata'];
      const fullName = isRecord(metadata) && typeof metadata['full_name'] === 'string' ? metadata['full_name'] : null;
      return {
        kind: 'user',
        user: {
          id: payload.sub,
          email,
          sessionId: typeof sessionId === 'string' && sessionId !== '' ? sessionId : null,
          fullName,
        },
      };
    } catch (error) {
      // The JWKS endpoint did not answer: the token may be fine, so this is not a 401.
      if (error instanceof errors.JWKSTimeout || !(error instanceof errors.JOSEError)) {
        this.logger.error(`Supabase JWKS unavailable: ${error instanceof Error ? error.name : 'unknown error'}`);
        return { kind: 'unavailable' };
      }
      return { kind: 'invalid' };
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readSupabaseUrl(): string | null {
  const raw = process.env['SUPABASE_URL']?.trim();
  if (raw === undefined || raw === '') return null;
  const url = new URL(raw); // a malformed address stops the process at start (ADR-002 "11. Правила за кода")
  return url.origin;
}
