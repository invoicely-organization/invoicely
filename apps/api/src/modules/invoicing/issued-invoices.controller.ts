import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  type InvoicePreview,
  type IssueInvoice,
  type IssuedInvoice,
  type IssuedInvoicePdf,
  type IssuedInvoicesQuery,
  type SaveIssuedInvoice,
  type UpdateIssuedInvoice,
  companyParamsSchema,
  issueInvoiceSchema,
  issuedInvoiceParamsSchema,
  issuedInvoicesQuerySchema,
  saveIssuedInvoiceSchema,
  updateIssuedInvoiceSchema,
} from '@invoicely/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { IssuedInvoicesService } from './issued-invoices.service.js';

// The addresses of the routes of the issued invoices of the registry (packages/shared/src/api/issued-invoices.ts;
// ADR-002 §9).
const LIST = 'companies/:companyId/issued-invoices';
const ONE = `${LIST}/:invoiceId`;

type CompanyParams = z.infer<typeof companyParamsSchema>;
type InvoiceParams = z.infer<typeof issuedInvoiceParamsSchema>;

// Thin handlers (ADR-002 §3): check the input by the schemas of the registry, call IssuedInvoicesService, return its
// answer. Every route needs an access to the company, and every one that is not a GET the role `accountant` (the
// guard; else 403, К14).
@Controller()
@UseGuards(CompanyAccessGuard)
export class IssuedInvoicesController {
  constructor(private readonly invoices: IssuedInvoicesService) {}

  @Get(LIST)
  list(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: CompanyParams,
    @Query(new ZodValidationPipe(issuedInvoicesQuerySchema)) query: IssuedInvoicesQuery,
  ): ReturnType<IssuedInvoicesService['list']> {
    return this.invoices.list(user, params.companyId, query);
  }

  @Post(LIST)
  create(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: CompanyParams,
    @Body(new ZodValidationPipe(saveIssuedInvoiceSchema)) body: SaveIssuedInvoice,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.invoices.create(user, params.companyId, body, key);
  }

  // Before the routes of one invoice: Nest matches in the order of the methods, and "preview" is not an id.
  @Post(`${LIST}/preview`)
  @HttpCode(200)
  preview(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: CompanyParams,
    @Body(new ZodValidationPipe(saveIssuedInvoiceSchema)) body: SaveIssuedInvoice,
  ): Promise<InvoicePreview> {
    return this.invoices.preview(user, params.companyId, body);
  }

  @Get(ONE)
  get(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(issuedInvoiceParamsSchema)) params: InvoiceParams,
  ): Promise<IssuedInvoice> {
    return this.invoices.get(user, params.companyId, params.invoiceId);
  }

  @Patch(ONE)
  update(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(issuedInvoiceParamsSchema)) params: InvoiceParams,
    @Body(new ZodValidationPipe(updateIssuedInvoiceSchema)) body: UpdateIssuedInvoice,
  ): Promise<IssuedInvoice> {
    return this.invoices.update(user, params.companyId, params.invoiceId, body);
  }

  @Post(`${ONE}/issue`)
  @HttpCode(200)
  issue(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(issuedInvoiceParamsSchema)) params: InvoiceParams,
    @Body(new ZodValidationPipe(issueInvoiceSchema)) body: IssueInvoice,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.invoices.issue(user, params.companyId, params.invoiceId, body, key);
  }

  // `host` is the address the request came to: the local driver of the files signs an address of this api with it.
  @Get(`${ONE}/pdf`)
  pdf(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(issuedInvoiceParamsSchema)) params: InvoiceParams,
    @Headers('host') host: string,
  ): Promise<IssuedInvoicePdf> {
    return this.invoices.pdf(user, params.companyId, params.invoiceId, `http://${host}`);
  }
}
