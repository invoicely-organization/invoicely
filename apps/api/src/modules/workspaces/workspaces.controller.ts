import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { type Me, WORKSPACE_NAME_MAX, type WorkspaceView, WorkspacesService } from './workspaces.service.js';

// The input of the routes of M1 (they are in M1_ROUTES of common/contract until they move to the registry of
// packages/shared). The messages are the texts of INV-80 К11.
const workspaceParams = z.object({ workspaceId: z.uuid({ error: 'Невалидна кантора' }) });

const renameWorkspaceBody = z.object({
  name: z
    .string({ error: 'Задължително поле' })
    .trim()
    .min(1, { error: 'Задължително поле' })
    .max(WORKSPACE_NAME_MAX, { error: 'До 200 знака' }),
  version: z.int({ error: 'Задължително поле' }).positive(),
});

export type MeResponse = Me;

// Thin handlers (ADR-002 §3): check the input, call WorkspacesService, return its answer.
@Controller()
export class WorkspacesController {
  constructor(private readonly workspaces: WorkspacesService) {}

  // GET /api/v1/me (ADR-002 §9, Профил): the user, his workspaces and his role in each; the first request after the
  // registration creates the workspace (INV-80).
  @Get('me')
  me(@CurrentUser() user: AuthUser): Promise<MeResponse> {
    return this.workspaces.me(user);
  }

  // GET /api/v1/workspaces/{workspaceId} (ADR-002 §9, Кантора).
  @Get('workspaces/:workspaceId')
  get(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParams)) params: z.infer<typeof workspaceParams>,
  ): Promise<WorkspaceView> {
    return this.workspaces.get(user, params.workspaceId);
  }

  // PATCH /api/v1/workspaces/{workspaceId} with { name, version } (ADR-002 §8, §9).
  @Patch('workspaces/:workspaceId')
  rename(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParams)) params: z.infer<typeof workspaceParams>,
    @Body(new ZodValidationPipe(renameWorkspaceBody)) body: z.infer<typeof renameWorkspaceBody>,
  ): Promise<WorkspaceView> {
    return this.workspaces.rename(user, params.workspaceId, body);
  }
}
