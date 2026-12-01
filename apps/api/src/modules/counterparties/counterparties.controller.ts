import { Body, Controller, Get, Headers, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  type Counterparty,
  type CounterpartyChanges,
  type NewCounterparty,
  companyParamsSchema,
  counterpartiesQuerySchema,
  counterpartyParamsSchema,
  createCounterpartySchema,
  updateCounterpartySchema,
} from '@invoicely/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { CounterpartiesService } from './counterparties.service.js';

// The addresses of the routes listCounterparties, createCounterparty, getCounterparty, updateCounterparty and
// checkCounterpartyVies of the registry (packages/shared/src/api/counterparties.ts; ADR-002 §9 "Контрагенти").
const LIST = 'companies/:companyId/counterparties';
const ONE = `${LIST}/:counterpartyId`;

// Thin handlers (ADR-002 §3): check the input by the schemas of the registry, call CounterpartiesService, return its
// answer. Every route needs an access to the company, and a change the role `accountant` (the guard; else 403, К11).
@Controller()
@UseGuards(CompanyAccessGuard)
export class CounterpartiesController {
  constructor(private readonly counterparties: CounterpartiesService) {}

  @Get(LIST)
  list(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
    @Query(new ZodValidationPipe(counterpartiesQuerySchema)) query: z.infer<typeof counterpartiesQuerySchema>,
  ): Promise<{ items: Counterparty[]; nextCursor: string | null }> {
    return this.counterparties.list(user, params.companyId, query);
  }

  @Post(LIST)
  create(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
    @Body(new ZodValidationPipe(createCounterpartySchema)) body: NewCounterparty,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.counterparties.create(user, params.companyId, body, key);
  }

  @Get(ONE)
  get(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(counterpartyParamsSchema)) params: z.infer<typeof counterpartyParamsSchema>,
  ): Promise<Counterparty> {
    return this.counterparties.get(user, params.companyId, params.counterpartyId);
  }

  @Patch(ONE)
  update(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(counterpartyParamsSchema)) params: z.infer<typeof counterpartyParamsSchema>,
    @Body(new ZodValidationPipe(updateCounterpartySchema)) body: CounterpartyChanges,
  ): Promise<Counterparty> {
    return this.counterparties.update(user, params.companyId, params.counterpartyId, body);
  }

  @Post(`${ONE}/vies-check`)
  checkVies(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(counterpartyParamsSchema)) params: z.infer<typeof counterpartyParamsSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.counterparties.checkVies(user, params.companyId, params.counterpartyId, key);
  }
}
