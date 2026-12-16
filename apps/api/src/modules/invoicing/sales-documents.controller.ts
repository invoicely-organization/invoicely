import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import {
  type CreateSalesDocument,
  type CreateSalesNote,
  type DocumentSheet,
  type IssueSalesDocument,
  type SalesDocument,
  type Owed,
  type SalesDocumentPayment,
  type SalesDocumentPdf,
  type SalesDocumentUbl,
  type SalesDocumentsQuery,
  type SalesRegister,
  type UpdateSalesDocument,
  type VoidNumber,
  type VoidSalesDocument,
  type VoidingProtocolPdf,
  companyParamsSchema,
  createSalesDocumentSchema,
  createSalesNoteSchema,
  issueSalesDocumentSchema,
  salesDocumentParamsSchema,
  salesDocumentPaymentSchema,
  salesDocumentsQuerySchema,
  updateSalesDocumentSchema,
  voidNumberSchema,
  voidSalesDocumentSchema,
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

  @Post(LIST)
  create(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: CompanyParams,
    @Body(new ZodValidationPipe(createSalesDocumentSchema)) body: CreateSalesDocument,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.documents.create(user, params.companyId, body, key);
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
  ): Promise<SalesDocument> {
    return this.documents.get(user, params.companyId, params.documentId);
  }

  @Put(`${ONE}/payment`)
  setPayment(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams,
    @Body(new ZodValidationPipe(salesDocumentPaymentSchema)) body: SalesDocumentPayment,
  ): Promise<SalesDocument> {
    return this.documents.setPayment(user, params.companyId, params.documentId, body);
  }

  @Patch(ONE)
  update(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams,
    @Body(new ZodValidationPipe(updateSalesDocumentSchema)) body: UpdateSalesDocument,
  ): Promise<SalesDocument> {
    return this.documents.update(user, params.companyId, params.documentId, body);
  }

  @Delete(ONE)
  @HttpCode(204)
  remove(@CurrentUser() user: AuthUser, @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams): Promise<void> {
    return this.documents.remove(user, params.companyId, params.documentId);
  }

  @Post(`${ONE}/issue`)
  @HttpCode(200)
  issue(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams,
    @Body(new ZodValidationPipe(issueSalesDocumentSchema)) body: IssueSalesDocument,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.documents.issue(user, params.companyId, params.documentId, body, key);
  }

  @Post(`${ONE}/void`)
  @HttpCode(200)
  void(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams,
    @Body(new ZodValidationPipe(voidSalesDocumentSchema)) body: VoidSalesDocument,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.documents.void(user, params.companyId, params.documentId, body, key);
  }

  // „КИ“ and „ДИ“ of an issued invoice.
  @Post(`${ONE}/notes`)
  note(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams,
    @Body(new ZodValidationPipe(createSalesNoteSchema)) body: CreateSalesNote,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.documents.draftFrom(user, params.companyId, params.documentId, { type: 'note', kind: body.kind }, key);
  }

  // „Фактура по нея“ of an issued proforma.
  @Post(`${ONE}/invoice`)
  invoiceByProforma(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.documents.draftFrom(user, params.companyId, params.documentId, { type: 'invoiceByProforma' }, key);
  }

  // „Нов документ на негово място“ of a void document.
  @Post(`${ONE}/replacement`)
  replacement(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.documents.draftFrom(user, params.companyId, params.documentId, { type: 'replacement' }, key);
  }

  @Get(`${ONE}/pdf`)
  pdf(@CurrentUser() user: AuthUser, @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams): Promise<SalesDocumentPdf> {
    return this.documents.pdf(user, params.companyId, params.documentId);
  }

  // „Покажи документа“.
  @Get(`${ONE}/sheet`)
  sheet(@CurrentUser() user: AuthUser, @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams): Promise<DocumentSheet> {
    return this.documents.sheet(user, params.companyId, params.documentId);
  }

  // „Протокол за анулиране“ of a void document.
  @Get(`${ONE}/voiding-protocol`)
  voidingProtocol(@CurrentUser() user: AuthUser, @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams): Promise<VoidingProtocolPdf> {
    return this.documents.voidingProtocol(user, params.companyId, params.documentId);
  }

  @Get(`${ONE}/ubl`)
  ubl(@CurrentUser() user: AuthUser, @Param(new ZodValidationPipe(salesDocumentParamsSchema)) params: DocumentParams): Promise<SalesDocumentUbl> {
    return this.documents.ubl(user, params.companyId, params.documentId);
  }
}
