import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import {
  type CompanyTransfer,
  companyParamsSchema,
  companyTransferActionSchema,
  companyTransferListQuerySchema,
  companyTransferParamsSchema,
  createCompanyTransferSchema,
  workspaceParamsSchema,
  workspaceTransferParamsSchema,
} from '@invoicely/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { CompanyTransfersService } from './company-transfers.service.js';

interface TransferList {
  readonly items: CompanyTransfer[];
  readonly nextCursor: string | null;
}

type ListQuery = z.infer<typeof companyTransferListQuerySchema>;

// Thin handlers (ADR-002 §3) of the routes of the move of a company of the registry (packages/shared transfers.ts,
// INV-87). The routes under /companies/{companyId} are behind the access guard (403 without an accountant access to
// write); those under /workspaces/{workspaceId} need the membership, which the service checks (403).
@Controller()
export class CompanyTransfersController {
  constructor(private readonly transfers: CompanyTransfersService) {}

  // POST /api/v1/companies/{companyId}/transfers with Idempotency-Key and { email }: 201 with the request.
  @Post('companies/:companyId/transfers')
  @UseGuards(CompanyAccessGuard)
  request(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
    @Body(new ZodValidationPipe(createCompanyTransferSchema)) body: z.infer<typeof createCompanyTransferSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.transfers.request(user, params.companyId, body, key);
  }

  // GET /api/v1/companies/{companyId}/transfers?status=
  @Get('companies/:companyId/transfers')
  @UseGuards(CompanyAccessGuard)
  async listOfCompany(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
    @Query(new ZodValidationPipe(companyTransferListQuerySchema)) query: ListQuery,
  ): Promise<TransferList> {
    return { items: await this.transfers.listOfCompany(user, params.companyId, query.status ?? null), nextCursor: null };
  }

  // POST /api/v1/companies/{companyId}/transfers/{transferId}/cancel with Idempotency-Key and { version }: 200.
  @Post('companies/:companyId/transfers/:transferId/cancel')
  @UseGuards(CompanyAccessGuard)
  @HttpCode(200)
  cancel(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyTransferParamsSchema)) params: z.infer<typeof companyTransferParamsSchema>,
    @Body(new ZodValidationPipe(companyTransferActionSchema)) body: z.infer<typeof companyTransferActionSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.transfers.cancel(user, params.companyId, params.transferId, body.version, key);
  }

  // GET /api/v1/workspaces/{workspaceId}/transfers?status=: the requests into the workspace.
  @Get('workspaces/:workspaceId/transfers')
  async listIntoWorkspace(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParamsSchema)) params: z.infer<typeof workspaceParamsSchema>,
    @Query(new ZodValidationPipe(companyTransferListQuerySchema)) query: ListQuery,
  ): Promise<TransferList> {
    return { items: await this.transfers.listIntoWorkspace(user, params.workspaceId, query.status ?? null), nextCursor: null };
  }

  // POST /api/v1/workspaces/{workspaceId}/transfers/{transferId}/accept with Idempotency-Key and { version }: 200.
  @Post('workspaces/:workspaceId/transfers/:transferId/accept')
  @HttpCode(200)
  accept(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceTransferParamsSchema)) params: z.infer<typeof workspaceTransferParamsSchema>,
    @Body(new ZodValidationPipe(companyTransferActionSchema)) body: z.infer<typeof companyTransferActionSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.transfers.accept(user, params.workspaceId, params.transferId, body.version, key);
  }

  // POST /api/v1/workspaces/{workspaceId}/transfers/{transferId}/decline with Idempotency-Key and { version }: 200.
  @Post('workspaces/:workspaceId/transfers/:transferId/decline')
  @HttpCode(200)
  decline(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceTransferParamsSchema)) params: z.infer<typeof workspaceTransferParamsSchema>,
    @Body(new ZodValidationPipe(companyTransferActionSchema)) body: z.infer<typeof companyTransferActionSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.transfers.decline(user, params.workspaceId, params.transferId, body.version, key);
  }
}
