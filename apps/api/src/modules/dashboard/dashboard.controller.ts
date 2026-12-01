import { Controller, Get, Param, Query } from '@nestjs/common';
import { type Dashboard, type DashboardQuery, dashboardQuerySchema, workspaceParamsSchema } from '@invoicely/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { DashboardService } from './dashboard.service.js';

// Thin handler (ADR-002 §3): the route getDashboard of the registry (packages/shared, dashboard.ts; INV-88).
@Controller()
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  // GET /api/v1/workspaces/{workspaceId}/dashboard?q=&state=&cursor= (ADR-002 §9; ADR-001 §8).
  @Get('workspaces/:workspaceId/dashboard')
  get(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParamsSchema)) params: z.infer<typeof workspaceParamsSchema>,
    @Query(new ZodValidationPipe(dashboardQuerySchema)) query: DashboardQuery,
  ): Promise<Dashboard> {
    return this.dashboard.get(user, params.workspaceId, query);
  }
}
