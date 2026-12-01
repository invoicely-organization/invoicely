import { Body, Controller, Get, Headers, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { parseLocalDate } from '@invoicely/domain/calendar';
import { isValidEik } from '@invoicely/domain/vat';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { type CompanyChange, type CompanyView, CompaniesService, type EikLookup } from './companies.service.js';

// The input of the routes of companies (ADR-002 §9). They are M1 routes, listed in M1_ROUTES of common/contract until
// they move to the registry of packages/shared. The rules and messages are those of the table of INV-82 "Какво правим".
const REQUIRED = 'Задължително поле';
const TEXT_MAX = 200;

function isLocalDate(value: string): boolean {
  try {
    parseLocalDate(value);
    return true;
  } catch {
    return false;
  }
}

// An optional text: missing stays missing (a PATCH leaves the field as it is); empty or spaces is null.
const optionalText = z
  .string()
  .trim()
  .max(TEXT_MAX, { error: 'До 200 знака' })
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v === null || v === '' ? null : v));

const optionalDate = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v === null || v === '' ? null : v))
  .refine((v) => v === undefined || v === null || isLocalDate(v), { error: 'Невалидна дата' });

const optionalEmail = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v === null || v === '' ? null : v))
  .refine((v) => v === undefined || v === null || z.email().safeParse(v).success, { error: 'Невалиден имейл' });

const optionalVatNumber = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v === null || v === '' ? null : v.toUpperCase().replace(/\s+/g, '')));

const name = z.string({ error: REQUIRED }).trim().min(1, { error: REQUIRED }).max(TEXT_MAX, { error: 'До 200 знака' });
const country = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^[A-Z]{2}$/.test(v), { error: 'Код на държава от 2 букви' });

const editableFields = {
  vatNumber: optionalVatNumber,
  vatRegisteredFrom: optionalDate,
  street: optionalText,
  streetNo: optionalText,
  city: optionalText,
  postalCode: optionalText,
  region: optionalText,
  phone: optionalText,
  email: optionalEmail,
};

const workspaceParams = z.object({ workspaceId: z.uuid({ error: 'Невалидна кантора' }) });
const companyParams = z.object({ companyId: z.uuid({ error: 'Невалидна фирма' }) });
const eikParams = z.object({ eik: z.string().trim() });

// "Дата на старт" ('YYYY-MM-DD'); its limits are checked by the service, which has the clock (INV-83 К9).
const startDate = z
  .string({ error: REQUIRED })
  .trim()
  .min(1, { error: REQUIRED })
  .refine((v) => isLocalDate(v), { error: 'Невалидна дата' });

const createCompanyBody = z.object({
  eik: z
    .string({ error: REQUIRED })
    .trim()
    .min(1, { error: REQUIRED })
    .refine((v) => isValidEik(v), { error: 'Невалиден ЕИК' }),
  name,
  ...editableFields,
  country: country.optional().transform((v) => v ?? 'BG'),
  startDate,
  // "Регистрирана на" (INV-83): optional, for a brand new company.
  registeredOn: optionalDate,
  // "Има служители" (INV-86 К6): on by default.
  hasEmployees: z.boolean().optional().transform((v) => v ?? true),
});

const updateCompanyBody = z.object({
  name: name.optional(),
  ...editableFields,
  country: country.optional(),
  // Changed only while the company has no records (INV-83 К7, К8).
  startDate: startDate.optional(),
  hasEmployees: z.boolean().optional(),
  version: z.int({ error: REQUIRED }).positive(),
});

type UpdateBody = z.infer<typeof updateCompanyBody>;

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

// Thin handlers (ADR-002 §3): check the input, call CompaniesService, return its answer.
@Controller()
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  // POST /api/v1/workspaces/{workspaceId}/companies with Idempotency-Key (ADR-002 §8, §9): 201 with the company.
  @Post('workspaces/:workspaceId/companies')
  create(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(workspaceParams)) params: z.infer<typeof workspaceParams>,
    @Body(new ZodValidationPipe(createCompanyBody)) body: z.infer<typeof createCompanyBody>,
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

  // GET /api/v1/companies/{companyId} (ADR-002 §9): only with an access to the company (the guard; else 403).
  @Get('companies/:companyId')
  @UseGuards(CompanyAccessGuard)
  get(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParams)) params: z.infer<typeof companyParams>,
  ): Promise<CompanyView> {
    return this.companies.get(user, params.companyId);
  }

  // PATCH /api/v1/companies/{companyId} with the changed fields and { version } (ADR-002 §8).
  @Patch('companies/:companyId')
  @UseGuards(CompanyAccessGuard)
  update(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParams)) params: z.infer<typeof companyParams>,
    @Body(new ZodValidationPipe(updateCompanyBody)) body: UpdateBody,
  ): Promise<CompanyView> {
    return this.companies.update(user, params.companyId, { fields: changedFields(body), version: body.version });
  }

  // GET /api/v1/registry/eik/{eik} (ADR-002 §9): the check digit and the data of VIES.
  @Get('registry/eik/:eik')
  lookupEik(@Param(new ZodValidationPipe(eikParams)) params: z.infer<typeof eikParams>): Promise<EikLookup> {
    return this.companies.lookupEik(params.eik);
  }
}
