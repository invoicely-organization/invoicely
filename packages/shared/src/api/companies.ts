import { z } from 'zod';
import { COMPANY_ACCESS_ROLES } from '../enums.ts';
import { isValidEik } from './eik.ts';
import {
  emptyAsNull,
  isLocalDate,
  listOf,
  localDateSchema,
  momentSchema,
  REQUIRED_FIELD_MESSAGE,
  updatedBySchema,
  uuidSchema,
  workspaceParamsSchema,
} from './primitives.ts';
import type { ApiRoute } from './route.ts';

// A company of a workspace (ADR-002 §9 "Фирми"; INV-82, INV-83), described as the api answers since M1 (INV-222). The
// rules and messages of the input are those of the table of INV-82 "Какво правим".

const TEXT_MAX = 200;
const TEXT_MAX_MESSAGE = 'До 200 знака';
const INVALID_DATE_MESSAGE = 'Невалидна дата';

const optionalText = z.string().trim().max(TEXT_MAX, { error: TEXT_MAX_MESSAGE }).nullable().optional().transform(emptyAsNull);

const optionalDate = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform(emptyAsNull)
  .refine((v) => v === undefined || v === null || isLocalDate(v), { error: INVALID_DATE_MESSAGE });

const optionalEmail = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform(emptyAsNull)
  .refine((v) => v === undefined || v === null || z.email().safeParse(v).success, { error: 'Невалиден имейл' });

// Upper case, without spaces.
const optionalVatNumber = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((v) => {
    const text = emptyAsNull(v);
    return typeof text === 'string' ? text.toUpperCase().replace(/\s+/g, '') : text;
  });

const name = z
  .string({ error: REQUIRED_FIELD_MESSAGE })
  .trim()
  .min(1, { error: REQUIRED_FIELD_MESSAGE })
  .max(TEXT_MAX, { error: TEXT_MAX_MESSAGE });

const country = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^[A-Z]{2}$/.test(v), { error: 'Код на държава от 2 букви' });

// "Дата на старт" ('YYYY-MM-DD'); its limits are checked by the api, which has the clock (INV-83 К9).
const startDate = z
  .string({ error: REQUIRED_FIELD_MESSAGE })
  .trim()
  .min(1, { error: REQUIRED_FIELD_MESSAGE })
  .refine((v) => isLocalDate(v), { error: INVALID_DATE_MESSAGE });

// The fields of the card a person may leave empty.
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

export const companySchema = z.object({
  id: uuidSchema,
  workspaceId: uuidSchema,
  eik: z.string(),
  name: z.string(),
  vatNumber: z.string().nullable(),
  vatRegisteredFrom: localDateSchema.nullable(),
  street: z.string().nullable(),
  streetNo: z.string().nullable(),
  city: z.string().nullable(),
  postalCode: z.string().nullable(),
  region: z.string().nullable(),
  country: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  // „Има служители“ (INV-86 К6): the deadlines of обр. 1 и обр. 6 and the reminder of Приложение 9 come from it.
  hasEmployees: z.boolean(),
  startDate: localDateSchema,
  // "Регистрирана на" (INV-83): optional, for a brand new company.
  registeredOn: localDateSchema.nullable(),
  // The company has records, so its start date does not change (INV-83 К8).
  startDateLocked: z.boolean(),
  version: z.int(),
  // The role of the user in the company; null for a member of the workspace without an access of his own.
  role: z.enum(COMPANY_ACCESS_ROLES).nullable(),
  updatedAt: momentSchema,
  updatedBy: updatedBySchema,
});
export type Company = z.infer<typeof companySchema>;

// The body of POST /workspaces/{workspaceId}/companies.
export const createCompanySchema = z.object({
  eik: z
    .string({ error: REQUIRED_FIELD_MESSAGE })
    .trim()
    .min(1, { error: REQUIRED_FIELD_MESSAGE })
    .refine((v) => isValidEik(v), { error: 'Невалиден ЕИК' }),
  name,
  ...editableFields,
  country: country.optional().transform((v) => v ?? 'BG'),
  startDate,
  registeredOn: optionalDate,
  // On by default.
  hasEmployees: z.boolean().optional().transform((v) => v ?? true),
});
export type CreateCompanyInput = z.input<typeof createCompanySchema>;
export type NewCompanyInput = z.output<typeof createCompanySchema>;

// The body of PATCH /companies/{companyId}: the changed fields and the `version` the client read (ADR-002 §8). A
// missing field is not changed. The start date changes only while the company has no records (INV-83 К7, К8).
export const updateCompanySchema = z.object({
  name: name.optional(),
  ...editableFields,
  country: country.optional(),
  startDate: startDate.optional(),
  hasEmployees: z.boolean().optional(),
  version: z.int({ error: REQUIRED_FIELD_MESSAGE }).positive(),
});
export type UpdateCompanyInput = z.input<typeof updateCompanySchema>;
export type CompanyChanges = z.output<typeof updateCompanySchema>;

// The path parameter of the card of a company (the text of INV-82).
export const companyCardParamsSchema = z.object({ companyId: z.uuid({ error: 'Невалидна фирма' }) });

// The company, its chart of accounts, its months and its fiscal year in one transaction. The ЕИК is once in a
// workspace: 409 COMPANY_ALREADY_IN_WORKSPACE with the company in `details.companyId`.
export const createCompany = {
  name: 'createCompany',
  method: 'POST',
  path: '/workspaces/{workspaceId}/companies',
  module: 'companies',
  access: 'write',
  idempotencyKey: true,
  params: workspaceParamsSchema,
  body: createCompanySchema,
  response: companySchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'IDEMPOTENCY_KEY_REQUIRED', 'IDEMPOTENCY_KEY_REUSED', 'COMPANY_ALREADY_IN_WORKSPACE'],
} as const satisfies ApiRoute;

export const getCompany = {
  name: 'getCompany',
  method: 'GET',
  path: '/companies/{companyId}',
  module: 'companies',
  access: 'read',
  idempotencyKey: false,
  params: companyCardParamsSchema,
  response: companySchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// An old `version` answers 409 VERSION_CONFLICT with the company in `details.current`; a new start date of a company
// with records 422 START_DATE_LOCKED.
export const updateCompany = {
  name: 'updateCompany',
  method: 'PATCH',
  path: '/companies/{companyId}',
  module: 'companies',
  access: 'write',
  idempotencyKey: false,
  params: companyCardParamsSchema,
  body: updateCompanySchema,
  response: companySchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'VERSION_CONFLICT', 'START_DATE_LOCKED'],
} as const satisfies ApiRoute;

// A company of the list on „/“ and in the switcher: its name and its ЕИК, nothing counted about it.
export const companyListItemSchema = z.object({ id: uuidSchema, name: z.string(), eik: z.string() });
export type CompanyListItem = z.infer<typeof companyListItemSchema>;

// The search of the list: a part of the name in any case or of the ЕИК (`q`), and the page `nextCursor` gave.
export const companyListQuerySchema = z.object({
  q: z.string().max(200).optional(),
  cursor: z.string().regex(/^\d+$/).optional(),
});
export type CompanyListQuery = z.infer<typeof companyListQuerySchema>;

// The companies of the workspace the user has an access to, by name, in pages of 100. The one read across the companies
// of a workspace (ADR-0005). Not a member of the workspace: 403.
export const listCompanies = {
  name: 'listCompanies',
  method: 'GET',
  path: '/workspaces/{workspaceId}/companies',
  module: 'companies',
  access: 'read',
  idempotencyKey: false,
  params: workspaceParamsSchema,
  query: companyListQuerySchema,
  response: listOf(companyListItemSchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;
