import { Body, Controller, Get, Headers, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  type NewProduct,
  type NextProductCode,
  type Product,
  type ProductChanges,
  type VatTreatment,
  companyParamsSchema,
  createProductSchema,
  productParamsSchema,
  productsQuerySchema,
  updateProductSchema,
  vatTreatmentsQuerySchema,
} from '@invoicely/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { DocumentsService } from './documents.service.js';

// The addresses of the routes listProducts, createProduct, getNextProductCode, getProduct and updateProduct of the
// registry (packages/shared/src/api/products.ts, INV-150), and of listVatTreatments (reference.ts, INV-119).
const PRODUCTS = 'companies/:companyId/products';
const PRODUCT = `${PRODUCTS}/:productId`;

// Thin handlers (ADR-002 §3): check the input by the schemas of the registry, call DocumentsService, return its answer.
// Every route needs an access to the company, and a change the role `accountant` (the guard; else 403, INV-156 К10).
@Controller()
@UseGuards(CompanyAccessGuard)
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  // GET /api/v1/companies/{companyId}/vat-treatments?documentKind=&date= (ADR-002 §9).
  @Get('companies/:companyId/vat-treatments')
  listVatTreatments(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
    @Query(new ZodValidationPipe(vatTreatmentsQuerySchema)) query: z.infer<typeof vatTreatmentsQuerySchema>,
  ): Promise<{ items: VatTreatment[]; nextCursor: null }> {
    return this.documents.listVatTreatments(user, params.companyId, query);
  }

  @Get(PRODUCTS)
  listProducts(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
    @Query(new ZodValidationPipe(productsQuerySchema)) query: z.infer<typeof productsQuerySchema>,
  ): Promise<{ items: Product[]; nextCursor: string | null }> {
    return this.documents.listProducts(user, params.companyId, query);
  }

  @Post(PRODUCTS)
  createProduct(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
    @Body(new ZodValidationPipe(createProductSchema)) body: NewProduct,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.documents.createProduct(user, params.companyId, body, key);
  }

  // Before the route of one product, so "next-code" is not read as a productId (the order of the registry).
  @Get(`${PRODUCTS}/next-code`)
  nextProductCode(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
  ): Promise<NextProductCode> {
    return this.documents.nextProductCode(user, params.companyId);
  }

  @Get(PRODUCT)
  getProduct(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(productParamsSchema)) params: z.infer<typeof productParamsSchema>,
  ): Promise<Product> {
    return this.documents.getProduct(user, params.companyId, params.productId);
  }

  @Patch(PRODUCT)
  updateProduct(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(productParamsSchema)) params: z.infer<typeof productParamsSchema>,
    @Body(new ZodValidationPipe(updateProductSchema)) body: ProductChanges,
  ): Promise<Product> {
    return this.documents.updateProduct(user, params.companyId, params.productId, body);
  }
}
