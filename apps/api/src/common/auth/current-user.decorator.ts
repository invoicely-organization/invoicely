import { createParamDecorator, type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { UNAUTHENTICATED_MESSAGE } from '@invoicely/shared';
import type { AuthRequest, AuthUser } from './auth-user.js';

// The user the AuthGuard checked. On a @Public() route there is none, and asking for it is a 401.
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext): AuthUser => {
  const user = context.switchToHttp().getRequest<AuthRequest>().authUser;
  if (user === undefined) {
    throw new UnauthorizedException({ error: { code: 'UNAUTHENTICATED', message: UNAUTHENTICATED_MESSAGE } });
  }
  return user;
});
