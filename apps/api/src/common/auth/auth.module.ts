import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './auth.guard.js';
import { LoginAudit } from './login-audit.js';
import { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';

// Infrastructure: the Supabase JWT check (ADR-002 "3. Модули", common/auth) as a guard on every route, and the login
// into the audit at the first request of a session (through common/db; common/auth imports no module, ADR-011).
@Global()
@Module({
  providers: [SupabaseJwtVerifier, LoginAudit, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AuthModule {}
