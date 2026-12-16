import { Body, Controller, Get, Headers, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import {
  type CompanyChanges,
  type CompanyListItem,
  type CompanyListQuery,
  companyCardParamsSchema,
  companyListQuerySchema,
  createCompanySchema,
  type NewCompanyInput,
  updateCompanySchema,
  workspaceParamsSchema,
} from '@invoicely/shared';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import type { VatNumberLookup } from '@invoicely/shared';
import { type CompanyChange, type CompanyView, CompaniesService, type EikLookup } from './companies.service.js';

// The input of the routes of companies is checked by their schemas of the registry of packages/shared
// (companies.ts).
const eikParams = z.object({ eik: z.string().trim() });
const vatNumberParamsSchema = z.object({ vatNumber: z.string().trim() });

type UpdateBody = CompanyChanges;

// The fields a PATCH sends; a missing field is not changed.
function changedFields(b: UpdateBody): CompanyChange {
  return {
    ...(b.name === undefined ? {} : { name: b.name }),
    ...(b.vatNumber === undefined ? {} : { vatNumber: b.vatNumber }),
    ...(b.vatRegisteredFrom === undefined ? {} : { vatRegisteredFrom: b.vatRegisteredFrom }),
    ...(b.street === undefined ? {} : { street: b.street }),
    ...(b.streetNo === undefined ? {} : { streetNo: b.streetNo }),
    ...(b.city === undefined ? {} : { city: b.city }),
    ...(b.postalCode === undefined ? {} : { postalCode: b.postalCode }),
    ...(b.region === undefined ? {} : { region: b.region }),
    ...(b.country === undefined ? {} : { country: b.country }),
    ...(b.phone === undefined ? {} : { phone: b.phone }),
    ...(b.email === undefined ? {} : { email: b.email }),
    ...(b.startDate === undefined ? {} : { startDate: b.startDate }),
    ...(b.hasEmployees === undefined ? {} : { hasEmployees: b.hasEmployees }),
  };
}

// Thin handlers: check the input, call CompaniesService, return its answer.
@Controller()
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  // GET /api/v1/workspaces/{workspaceId}/companies?q=: the companies of the workspace the user has an access to.
  @Get('workspaces/:workspaceId/companies')
  list(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParamsSchema)) params: z.infer<typeof workspaceParamsSchema>,
    @Query(new ZodValidationPipe(companyListQuerySchema)) query: CompanyListQuery,
  ): Promise<{ items: CompanyListItem[] }> {
    return this.companies.list(user, params.workspaceId, query);
  }

  // POST /api/v1/workspaces/{workspaceId}/companies with Idempotency-Key: 201 with the company.
  @Post('workspaces/:workspaceId/companies')
  create(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParamsSchema)) params: z.infer<typeof workspaceParamsSchema>,
    @Body(new ZodValidationPipe(createCompanySchema)) body: NewCompanyInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.companies.create(
      user,
      params.workspaceId,
      {
        eik: body.eik,
        name: body.name,
        vatNumber: body.vatNumber ?? null,
        vatRegisteredFrom: body.vatRegisteredFrom ?? null,
        street: body.street ?? null,
        streetNo: body.streetNo ?? null,
        city: body.city ?? null,
        postalCode: body.postalCode ?? null,
        region: body.region ?? null,
        country: body.country,
        phone: body.phone ?? null,
        email: body.email ?? null,
        startDate: body.startDate,
        registeredOn: body.registeredOn ?? null,
        hasEmployees: body.hasEmployees,
      },
      key,
    );
  }

  // GET /api/v1/companies/{companyId}: only with an access to the company (the guard; else 403).
  @Get('companies/:companyId')
  @UseGuards(CompanyAccessGuard)
  get(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyCardParamsSchema)) params: z.infer<typeof companyCardParamsSchema>,
  ): Promise<CompanyView> {
    return this.companies.get(user, params.companyId);
  }

  // PATCH /api/v1/companies/{companyId} with the changed fields and { version }.
  @Patch('companies/:companyId')
  @UseGuards(CompanyAccessGuard)
  update(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyCardParamsSchema)) params: z.infer<typeof companyCardParamsSchema>,
    @Body(new ZodValidationPipe(updateCompanySchema)) body: UpdateBody,
  ): Promise<CompanyView> {
    return this.companies.update(user, params.companyId, { fields: changedFields(body), version: body.version });
  }

  // GET /api/v1/registry/eik/{eik}: the check digit and the data of VIES.
  @Get('registry/eik/:eik')
  lookupEik(@Param(new ZodValidationPipe(eikParams)) params: z.infer<typeof eikParams>): Promise<EikLookup> {
    return this.companies.lookupEik(params.eik);
  }

  // GET /api/v1/registry/vat/{vatNumber}: what VIES knows about a VAT number of another member state.
  @Get('registry/vat/:vatNumber')
  lookupVatNumber(@Param(new ZodValidationPipe(vatNumberParamsSchema)) params: z.infer<typeof vatNumberParamsSchema>): Promise<VatNumberLookup> {
    return this.companies.lookupVatNumber(params.vatNumber);
  }
}
