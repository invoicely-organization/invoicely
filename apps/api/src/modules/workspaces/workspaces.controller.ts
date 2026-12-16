import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import type { z } from 'zod';
import { type AuthUser, CurrentUser, Public } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { DailyWork } from '../../common/jobs/index.js';
import {
  changeMemberCompaniesSchema,
  createInvitationSchema,
  invitationParamsSchema,
  invitationTokenParamsSchema,
  memberParamsSchema,
  type RenameWorkspaceInput,
  renameWorkspaceSchema,
  workspaceParamsSchema,
} from '@invoicely/shared';
import { ZodValidationPipe } from '../../common/validation/index.js';
import {
  type AcceptedInvitation,
  type CreatedInvitation,
  type InvitationCard,
  type InvitationView,
  type Me,
  type MemberView,
  type WorkspaceView,
  WorkspacesService,
} from './workspaces.service.js';

// The input of every route is checked by its schema of the registry of packages/shared (workspaces.ts, team.ts),
// and the answer has the form of its response schema.
export type MeResponse = Me;

// Thin handlers: check the input, call WorkspacesService, return its answer.
@Controller()
export class WorkspacesController {
  constructor(
    private readonly workspaces: WorkspacesService,
    private readonly daily: DailyWork,
  ) {}

  // GET /api/v1/me: the user and his workspaces, his own and those he was invited to; the first request creates his own
  // workspace. The first one of the day also starts the work of the day of the server; the answer does not wait
  // for it.
  @Get('me')
  async me(@CurrentUser() user: AuthUser): Promise<MeResponse> {
    const me = await this.workspaces.me(user);
    this.daily.start();
    return me;
  }

  // GET /api/v1/workspaces/{workspaceId}.
  @Get('workspaces/:workspaceId')
  get(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParamsSchema)) params: z.infer<typeof workspaceParamsSchema>,
  ): Promise<WorkspaceView> {
    return this.workspaces.get(user, params.workspaceId);
  }

  // PATCH /api/v1/workspaces/{workspaceId} with { name, version }.
  @Patch('workspaces/:workspaceId')
  rename(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParamsSchema)) params: z.infer<typeof workspaceParamsSchema>,
    @Body(new ZodValidationPipe(renameWorkspaceSchema)) body: RenameWorkspaceInput,
  ): Promise<WorkspaceView> {
    return this.workspaces.rename(user, params.workspaceId, body);
  }

  // GET /api/v1/workspaces/{workspaceId}/members.
  @Get('workspaces/:workspaceId/members')
  members(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParamsSchema)) params: z.infer<typeof workspaceParamsSchema>,
  ): Promise<{ items: MemberView[] }> {
    return this.workspaces.members(user, params.workspaceId);
  }

  // PUT /api/v1/workspaces/{workspaceId}/members/{userId}/companies with { allCompanies, companyIds } -> the member.
  @Put('workspaces/:workspaceId/members/:userId/companies')
  changeMemberCompanies(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(memberParamsSchema)) params: z.infer<typeof memberParamsSchema>,
    @Body(new ZodValidationPipe(changeMemberCompaniesSchema)) body: z.output<typeof changeMemberCompaniesSchema>,
  ): Promise<MemberView> {
    return this.workspaces.changeMemberCompanies(user, params.workspaceId, params.userId, body);
  }

  // DELETE /api/v1/workspaces/{workspaceId}/members/{userId}: removal of another member.
  @Delete('workspaces/:workspaceId/members/:userId')
  @HttpCode(204)
  removeMember(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(memberParamsSchema)) params: z.infer<typeof memberParamsSchema>,
  ): Promise<void> {
    return this.workspaces.removeMember(user, params.workspaceId, params.userId);
  }

  // GET /api/v1/workspaces/{workspaceId}/invitations: the pending ones.
  @Get('workspaces/:workspaceId/invitations')
  invitations(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParamsSchema)) params: z.infer<typeof workspaceParamsSchema>,
  ): Promise<{ items: InvitationView[] }> {
    return this.workspaces.invitations(user, params.workspaceId);
  }

  // POST /api/v1/workspaces/{workspaceId}/invitations with Idempotency-Key and { email, allCompanies, companyIds } ->
  // 201 with the link.
  @Post('workspaces/:workspaceId/invitations')
  invite(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParamsSchema)) params: z.infer<typeof workspaceParamsSchema>,
    @Body(new ZodValidationPipe(createInvitationSchema)) body: z.output<typeof createInvitationSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<CreatedInvitation> {
    // Every POST that creates a record carries an Idempotency-Key, so a repeated request creates nothing twice.
    const key = requireIdempotencyKey(idempotencyKey);
    return this.workspaces.invite(user, params.workspaceId, body, key);
  }

  // DELETE /api/v1/workspaces/{workspaceId}/invitations/{id}: „Отмени“.
  @Delete('workspaces/:workspaceId/invitations/:id')
  @HttpCode(204)
  cancelInvitation(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(invitationParamsSchema)) params: z.infer<typeof invitationParamsSchema>,
  ): Promise<void> {
    return this.workspaces.cancelInvitation(user, params.workspaceId, params.id);
  }

  // GET /api/v1/invitations/{token}: the card of the link, before the login; the token is the access.
  @Public()
  @Get('invitations/:token')
  invitationCard(
    @Param(new ZodValidationPipe(invitationTokenParamsSchema)) params: z.infer<typeof invitationTokenParamsSchema>,
  ): Promise<InvitationCard> {
    return this.workspaces.invitationCard(params.token);
  }

  // POST /api/v1/invitations/{token}/accept.
  @Post('invitations/:token/accept')
  @HttpCode(200)
  accept(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(invitationTokenParamsSchema)) params: z.infer<typeof invitationTokenParamsSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<AcceptedInvitation> {
    // The key is required as on every POST that creates a record; the repeat is safe without keeping the
    // answer, because the invitation is used once.
    requireIdempotencyKey(idempotencyKey);
    return this.workspaces.acceptInvitation(user, params.token);
  }
}
