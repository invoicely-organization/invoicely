import { Controller, Get } from '@nestjs/common';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';

export interface MeResponse {
  readonly id: string;
  readonly email: string;
}

@Controller()
export class WorkspacesController {
  // GET /api/v1/me (ADR-002 "9. API на v1", Профил). For now only the user's id and email from the checked token; the
  // workspaces and the role come with the registration (INV-80).
  @Get('me')
  me(@CurrentUser() user: AuthUser): MeResponse {
    return { id: user.id, email: user.email };
  }
}
