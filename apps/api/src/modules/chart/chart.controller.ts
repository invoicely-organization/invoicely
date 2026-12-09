import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { type ChartAccount, companyParamsSchema, type VatTreatment, vatTreatmentsQuerySchema } from '@invoicely/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { ChartService } from './chart.service.js';

// Thin handlers (ADR-002 §3) of the routes `listChartAccounts` and `listVatTreatments` (INV-119) of the registry
// (packages/shared). The chart is read only in M1: there is no route that writes it (INV-83 К14).
@Controller()
export class ChartController {
  constructor(private readonly chart: ChartService) {}

  // GET /api/v1/companies/{companyId}/chart-accounts (ADR-002 §9): only with an access to the company (else 403).
  @Get('companies/:companyId/chart-accounts')
  @UseGuards(CompanyAccessGuard)
  list(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
  ): Promise<{ items: ChartAccount[]; nextCursor: null }> {
    return this.chart.list(user, params.companyId);
  }

  // GET /api/v1/companies/{companyId}/vat-treatments?documentKind=&date= (ADR-002 §9): only with an access to the
  // company (else 403).
  @Get('companies/:companyId/vat-treatments')
  @UseGuards(CompanyAccessGuard)
  listVatTreatments(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
    @Query(new ZodValidationPipe(vatTreatmentsQuerySchema)) query: z.infer<typeof vatTreatmentsQuerySchema>,
  ): Promise<{ items: VatTreatment[]; nextCursor: null }> {
    return this.chart.listVatTreatments(user, params.companyId, query);
  }
}
