import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './auth.guard.js';
import { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';

// Infrastructure: the Supabase JWT check (ADR-002 "3. Модули", common/auth) as a guard on every route.
@Global()
@Module({
  providers: [SupabaseJwtVerifier, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AuthModule {}
