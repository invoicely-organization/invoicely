import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { DailyWork } from '../../common/jobs/index.js';
import { emailSchema, workspaceParamsSchema } from '@invoicely/shared';
import { ZodValidationPipe } from '../../common/validation/index.js';
import {
  type AcceptedInvitation,
  type CreatedInvitation,
  INVITATION_ROLES,
  type InvitationView,
  type Me,
  type MemberView,
  WORKSPACE_NAME_MAX,
  type WorkspaceView,
  WorkspacesService,
} from './workspaces.service.js';

// INV-85: the routes of the team (ADR-002 §9, Кантора). The email is the one field of the screen (the table "Поле":
// валиден имейл); the owner of a company (role company_owner with companyId) is invited only through the api (К15).
const memberParams = workspaceParamsSchema.extend({ userId: z.uuid({ error: 'Невалиден член' }) });

const invitationParams = workspaceParamsSchema.extend({ id: z.uuid({ error: 'Невалидна покана' }) });

const tokenParams = z.object({ token: z.string().min(1, { error: 'Невалидна покана' }).max(200, { error: 'Невалидна покана' }) });

const inviteBody = z
  .object({
    email: emailSchema,
    role: z.enum(INVITATION_ROLES, { error: 'Невалидна роля' }).default('accountant'),
    companyId: z.uuid({ error: 'Невалидна фирма' }).optional(),
  })
  .refine((b) => b.role !== 'company_owner' || b.companyId !== undefined, {
    path: ['companyId'],
    error: 'Задължително поле',
  });

// The input of the routes of M1 (they are in M1_ROUTES of common/contract until they move to the registry of
// packages/shared). The messages are the texts of INV-80 К11; the workspace in the path is `workspaceParamsSchema`.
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
  constructor(
    private readonly workspaces: WorkspacesService,
    private readonly daily: DailyWork,
  ) {}

  // GET /api/v1/me (ADR-002 §9, Профил): the user, his workspaces and his role in each; the first request after the
  // registration creates the workspace (INV-80). The first one of the day also starts the work of the day of his
  // workspaces and of the server (INV-221 т. 3, т. 4); the answer does not wait for it.
  @Get('me')
  async me(@CurrentUser() user: AuthUser): Promise<MeResponse> {
    const me = await this.workspaces.me(user);
    this.daily.start(me.workspaces.map((w) => w.id));
    return me;
  }

  // GET /api/v1/workspaces/{workspaceId} (ADR-002 §9, Кантора).
  @Get('workspaces/:workspaceId')
  get(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParamsSchema)) params: z.infer<typeof workspaceParamsSchema>,
  ): Promise<WorkspaceView> {
    return this.workspaces.get(user, params.workspaceId);
  }

  // PATCH /api/v1/workspaces/{workspaceId} with { name, version } (ADR-002 §8, §9).
  @Patch('workspaces/:workspaceId')
  rename(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParamsSchema)) params: z.infer<typeof workspaceParamsSchema>,
    @Body(new ZodValidationPipe(renameWorkspaceBody)) body: z.infer<typeof renameWorkspaceBody>,
  ): Promise<WorkspaceView> {
    return this.workspaces.rename(user, params.workspaceId, body);
  }

  // GET /api/v1/workspaces/{workspaceId}/members (INV-85, "Екип").
  @Get('workspaces/:workspaceId/members')
  members(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParamsSchema)) params: z.infer<typeof workspaceParamsSchema>,
  ): Promise<{ items: MemberView[] }> {
    return this.workspaces.members(user, params.workspaceId);
  }

  // DELETE /api/v1/workspaces/{workspaceId}/members/{userId}: removal, or leaving with one's own id.
  @Delete('workspaces/:workspaceId/members/:userId')
  @HttpCode(204)
  removeMember(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(memberParams)) params: z.infer<typeof memberParams>,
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

  // POST /api/v1/workspaces/{workspaceId}/invitations with Idempotency-Key and { email } -> 201 with the link.
  @Post('workspaces/:workspaceId/invitations')
  invite(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParamsSchema)) params: z.infer<typeof workspaceParamsSchema>,
    @Body(new ZodValidationPipe(inviteBody)) body: z.infer<typeof inviteBody>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<CreatedInvitation> {
    // ADR-002 §8: every POST that creates a record carries an Idempotency-Key.
    const key = requireIdempotencyKey(idempotencyKey);
    return this.workspaces.invite(
      user,
      params.workspaceId,
      { email: body.email, role: body.role, companyId: body.companyId ?? null },
      key,
    );
  }

  // DELETE /api/v1/workspaces/{workspaceId}/invitations/{id}: „Отмени“.
  @Delete('workspaces/:workspaceId/invitations/:id')
  @HttpCode(204)
  cancelInvitation(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(invitationParams)) params: z.infer<typeof invitationParams>,
  ): Promise<void> {
    return this.workspaces.cancelInvitation(user, params.workspaceId, params.id);
  }

  // POST /api/v1/invitations/{token}/accept.
  @Post('invitations/:token/accept')
  @HttpCode(200)
  accept(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(tokenParams)) params: z.infer<typeof tokenParams>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<AcceptedInvitation> {
    // The key is required as on every POST that creates a record (ADR-002 §8); the repeat is safe without keeping the
    // answer, because the invitation is used once.
    requireIdempotencyKey(idempotencyKey);
    return this.workspaces.acceptInvitation(user, params.token);
  }
}
