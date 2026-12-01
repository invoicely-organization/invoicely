import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import {
  type BankAccount,
  type BankAccountChanges,
  bankAccountParamsSchema,
  companyParamsSchema,
  createBankAccountSchema,
  type NewBankAccount,
  updateBankAccountSchema,
} from '@invoicely/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { BankAccountsService } from './bank-accounts.service.js';

// The addresses of the routes listBankAccounts, createBankAccount, updateBankAccount and removeBankAccount of the
// registry (packages/shared/src/api/bank-accounts.ts; ADR-002 §9, the row "Фирми").
const LIST = 'companies/:companyId/bank-accounts';
const ONE = `${LIST}/:bankAccountId`;

// Thin handlers (ADR-002 §3): check the input by the schemas of the registry, call BankAccountsService, return its
// answer. Every route needs an access to the company (the guard; else 403, INV-92 К15).
@Controller()
@UseGuards(CompanyAccessGuard)
export class BankAccountsController {
  constructor(private readonly bankAccounts: BankAccountsService) {}

  @Get(LIST)
  list(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
  ): Promise<{ items: BankAccount[]; nextCursor: null }> {
    return this.bankAccounts.list(user, params.companyId);
  }

  @Post(LIST)
  create(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
    @Body(new ZodValidationPipe(createBankAccountSchema)) body: NewBankAccount,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.bankAccounts.create(user, params.companyId, body, key);
  }

  @Patch(ONE)
  update(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(bankAccountParamsSchema)) params: z.infer<typeof bankAccountParamsSchema>,
    @Body(new ZodValidationPipe(updateBankAccountSchema)) body: BankAccountChanges,
  ): Promise<BankAccount> {
    return this.bankAccounts.update(user, params.companyId, params.bankAccountId, body);
  }

  @Delete(ONE)
  @HttpCode(204)
  remove(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(bankAccountParamsSchema)) params: z.infer<typeof bankAccountParamsSchema>,
  ): Promise<void> {
    return this.bankAccounts.remove(user, params.companyId, params.bankAccountId);
  }
}
