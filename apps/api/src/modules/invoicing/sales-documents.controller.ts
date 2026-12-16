import { Body, Controller, Get, Headers, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import {
  type IssuedInvoice,
  type Owed,
  type SalesDocumentPayment,
  type SalesDocumentsQuery,
  type SalesRegister,
  type VoidNumber,
  companyParamsSchema,
  salesDocumentParamsSchema,
  salesDocumentPaymentSchema,
  salesDocumentsQuerySchema,
  voidNumberSchema,
} from '@invoicely/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { SalesDocumentsService } from './sales-documents.service.js';

// The addresses of the routes of the sales documents of the registry (packages/shared/src/api/sales-documents.ts).
const LIST = 'companies/:companyId/sales-documents';
const ONE = `${LIST}/:documentId`;

type CompanyParams = z.infer<typeof companyParamsSchema>;
type DocumentParams = z.infer<typeof salesDocumentParamsSchema>;

// Thin handlers: check the input by the schemas of the registry, call SalesDocumentsService, return its answer. Every
// route needs an access to the company (the guard; else 403).
@Controller()
@UseGuards(CompanyAccessGuard)
export class SalesDocumentsController {
  constructor(private readonly documents: SalesDocumentsService) {}

  @Get(LIST)
  register(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: CompanyParams,
    @Query(new ZodValidationPipe(salesDocumentsQuerySchema)) query: SalesDocumentsQuery,
  ): Promise<SalesRegister> {
    return this.documents.register(user, params.companyId, query);
  }

  // „Дължи“ of the counterparties of the company (packages/shared/src/api/owed.ts).
  @Get('companies/:companyId/owed')
  owed(@CurrentUser() user: AuthUser, @Param(new ZodValidationPipe(companyParamsSchema)) params: CompanyParams): Promise<Owed> {
    return this.documents.owed(user, params.companyId);
  }

  // Before the routes of one document: Nest matches in the order of the methods, and "void-number" is not an id.
  @Post(`${LIST}/void-number`)
  voidNumber(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: CompanyParams,
    @Body(new ZodValidationPipe(voidNumberSchema)) body: VoidNumber,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.documents.voidNumber(user, params.companyId, body, key);
  }

  @Get(ONE)
  get(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams,
  ): Promise<IssuedInvoice> {
    return this.documents.get(user, params.companyId, params.documentId);
  }

  @Put(`${ONE}/payment`)
  setPayment(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams,
    @Body(new ZodValidationPipe(salesDocumentPaymentSchema)) body: SalesDocumentPayment,
  ): Promise<IssuedInvoice> {
    return this.documents.setPayment(user, params.companyId, params.documentId, body);
  }
}
