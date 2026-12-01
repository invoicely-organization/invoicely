import { Body, Controller, Get, Headers, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { ChecksService, type FindingView } from './checks.service.js';

// The input of the routes of the findings (ADR-002 §9 "Находки"). They are M1 routes, listed in M1_ROUTES of
// common/contract until they move to the registry of packages/shared.
const REASON_REQUIRED = 'Въведи причина';
const REASON_MAX = 500;

const companyParams = z.object({ companyId: z.uuid({ error: 'Невалидна фирма' }) });
const findingParams = companyParams.extend({ findingId: z.uuid({ error: 'Невалидна находка' }) });

const dismissBody = z.object({
  // "Защо е наред?": empty or spaces only is refused (INV-84 К5).
  reason: z
    .string({ error: REASON_REQUIRED })
    .trim()
    .min(1, { error: REASON_REQUIRED })
    .max(REASON_MAX, { error: `До ${String(REASON_MAX)} знака` }),
  // The version the user saw (ADR-002 §8 "Версия").
  version: z.int({ error: 'Задължително поле' }).positive(),
});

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
    @Param(new ZodValidationPipe(companyParams)) params: z.infer<typeof companyParams>,
  ): Promise<FindingsList> {
    return { items: await this.checks.listOpen(user, params.companyId), nextCursor: null };
  }

  // POST /api/v1/companies/{companyId}/findings/{findingId}/dismiss with Idempotency-Key and { reason, version }: 200
  // with the dismissed finding.
  @Post(':findingId/dismiss')
  @HttpCode(200)
  dismiss(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(findingParams)) params: z.infer<typeof findingParams>,
    @Body(new ZodValidationPipe(dismissBody)) body: z.infer<typeof dismissBody>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.checks.dismiss(user, params.companyId, params.findingId, body, key);
  }
}
