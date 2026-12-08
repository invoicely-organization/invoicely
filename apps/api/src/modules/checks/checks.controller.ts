import { companyParamsSchema, type DismissFindingInput, dismissFindingSchema, findingParamsSchema } from '@invoicely/shared';
import { Body, Controller, Get, Headers, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { ChecksService, type FindingView } from './checks.service.js';

// The input of the routes of the findings (ADR-002 §9 "Находки") is checked by their schemas of the registry of
// packages/shared (findings.ts; INV-222).
export interface FindingsList {
  readonly items: FindingView[];
  readonly nextCursor: string | null;
}

// Thin handlers (ADR-002 §3): check the input, call ChecksService, return its answer. Every route is under
// /companies/{companyId}, behind the access guard: without an access to the company the answer is 403.
@Controller('companies/:companyId/findings')
@UseGuards(CompanyAccessGuard)
export class ChecksController {
  constructor(private readonly checks: ChecksService) {}

  // GET /api/v1/companies/{companyId}/findings: the open findings of the company, as a list (ADR-002 §8 "Списъци").
  @Get()
  async list(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
  ): Promise<FindingsList> {
    return { items: await this.checks.listOpen(user, params.companyId), nextCursor: null };
  }

  // POST /api/v1/companies/{companyId}/findings/{findingId}/dismiss with Idempotency-Key and { reason, version }: 200
  // with the dismissed finding.
  @Post(':findingId/dismiss')
  @HttpCode(200)
  dismiss(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(findingParamsSchema)) params: z.infer<typeof findingParamsSchema>,
    @Body(new ZodValidationPipe(dismissFindingSchema)) body: DismissFindingInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.checks.dismiss(user, params.companyId, params.findingId, body, key);
  }
}
