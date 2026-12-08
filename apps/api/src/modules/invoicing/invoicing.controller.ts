import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import {
  type NumberSequence,
  type SetStartNumber,
  companyParamsSchema,
  sequenceParamsSchema,
  setStartNumberSchema,
} from '@invoicely/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { InvoicingService } from './invoicing.service.js';

// The addresses of the routes listSequences and setSequenceStartNumber of the registry
// (packages/shared/src/api/sequences.ts; ADR-002 §9).
const LIST = 'companies/:companyId/sequences';

// Thin handlers (ADR-002 §3): check the input by the schemas of the registry, call InvoicingService, return its answer.
// Every route needs an access to the company, and the setting of a start number the role `accountant` (the guard; else
// 403, К10).
@Controller()
@UseGuards(CompanyAccessGuard)
export class InvoicingController {
  constructor(private readonly invoicing: InvoicingService) {}

  @Get(LIST)
  list(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
  ): Promise<{ items: NumberSequence[]; nextCursor: null }> {
    return this.invoicing.list(user, params.companyId);
  }

  @Patch(`${LIST}/:kind`)
  setStartNumber(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(sequenceParamsSchema)) params: z.infer<typeof sequenceParamsSchema>,
    @Body(new ZodValidationPipe(setStartNumberSchema)) body: SetStartNumber,
  ): Promise<NumberSequence> {
    return this.invoicing.setStartNumber(user, params.companyId, params.kind, body);
  }
}
