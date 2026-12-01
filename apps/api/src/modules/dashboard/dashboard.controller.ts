import { Controller, Get, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { type Dashboard, DashboardService } from './dashboard.service.js';

const workspaceParams = z.object({ workspaceId: z.uuid({ error: 'Невалидна кантора' }) });
const dashboardQuery = z.object({ q: z.string().max(200).optional() });

// Thin handler (ADR-002 §3). An M1 route, in M1_ROUTES of common/contract until it moves to the registry.
@Controller()
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  // GET /api/v1/workspaces/{workspaceId}/dashboard?q= (ADR-002 §9; ADR-001 §8).
  @Get('workspaces/:workspaceId/dashboard')
  get(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParams)) params: z.infer<typeof workspaceParams>,
    @Query(new ZodValidationPipe(dashboardQuery)) query: z.infer<typeof dashboardQuery>,
  ): Promise<Dashboard> {
    return this.dashboard.get(user, params.workspaceId, query.q ?? '');
  }
}
