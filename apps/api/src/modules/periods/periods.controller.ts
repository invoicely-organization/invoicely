import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { companyParamsSchema, type PeriodList } from '@invoicely/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { PeriodsService } from './periods.service.js';

// Thin handler (ADR-002 §3) of the route `listPeriods` of the registry (packages/shared).
@Controller()
export class PeriodsController {
  constructor(private readonly periods: PeriodsService) {}

  // GET /api/v1/companies/{companyId}/periods (ADR-002 §9): only with an access to the company (the guard; else 403).
  @Get('companies/:companyId/periods')
  @UseGuards(CompanyAccessGuard)
  list(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
  ): Promise<PeriodList> {
    return this.periods.list(user, params.companyId);
  }
}
