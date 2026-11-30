import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthRequest } from './auth-user.js';
import { IS_PUBLIC } from './public.decorator.js';
import { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';

const BEARER = /^Bearer\s+(\S+)$/i;

// Global guard: every route needs a valid Supabase JWT unless it is marked @Public(). ADR-002 "3. Модули": the path of
// a request starts with the JWT check.
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly verifier: SupabaseJwtVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic === true) return true;

    const request = context.switchToHttp().getRequest<AuthRequest>();
    const token = BEARER.exec(request.headers.authorization ?? '')?.[1];
    if (token === undefined) throw unauthenticated();

    const result = await this.verifier.verify(token);
    if (result.kind === 'unavailable') {
      throw new ServiceUnavailableException({
        error: { code: 'AUTH_UNAVAILABLE', message: 'Входът не работи в момента. Опитай пак.' },
      });
    }
    if (result.kind === 'invalid') throw unauthenticated();
    request.authUser = result.user;
    return true;
  }
}

function unauthenticated(): UnauthorizedException {
  return new UnauthorizedException({ error: { code: 'UNAUTHENTICATED', message: 'Нужен е вход' } });
}
