import { z } from 'zod';
import { isValidEik } from './eik.ts';
import {
  emptyAsNull,
  isLocalDate,
  localDateSchema,
  momentSchema,
  REQUIRED_FIELD_MESSAGE,
  updatedBySchema,
  uuidSchema,
  workspaceParamsSchema,
} from './primitives.ts';
import type { ApiRoute } from './route.ts';

// A company of a workspace, described as the api answers, with the rules and messages of its input.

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

// "Дата на старт" ('YYYY-MM-DD'); its limits are checked by the api, which has the clock.
const startDate = z
  .string({ error: REQUIRED_FIELD_MESSAGE })
  .trim()
  .min(1, { error: REQUIRED_FIELD_MESSAGE })
  .refine((v) => isLocalDate(v), { error: INVALID_DATE_MESSAGE });

// The VAT number and „ДДС регистрация от“ go together: the act of registration gives both and the register keeps both
// (ЗДДС чл. 94, ал. 2). The number alone does not say from when the company charges VAT, so the date is asked, never
// assumed; VIES says only that the number is valid today. Of the company as it will be stored (a PATCH with the stored
// fields under it): the field that is missing, with its text.
export const VAT_REGISTERED_FROM_REQUIRED_MESSAGE =
  'Фирма с ДДС номер е регистрирана по ДДС: напиши датата от акта за регистрация. От нея документите са с ДДС';
export const VAT_NUMBER_REQUIRED_MESSAGE = 'Дата на регистрация по ДДС има само фирма с ДДС номер: напиши номера или махни датата';

export function vatRegistrationIssue(fields: {
  readonly vatNumber: string | null;
  readonly vatRegisteredFrom: string | null;
}): { readonly path: 'vatNumber' | 'vatRegisteredFrom'; readonly message: string } | null {
  const hasNumber = (fields.vatNumber ?? '').trim() !== '';
  const hasDate = (fields.vatRegisteredFrom ?? '').trim() !== '';
  if (hasNumber && !hasDate) return { path: 'vatRegisteredFrom', message: VAT_REGISTERED_FROM_REQUIRED_MESSAGE };
  if (hasDate && !hasNumber) return { path: 'vatNumber', message: VAT_NUMBER_REQUIRED_MESSAGE };
  return null;
}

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
  // „Има служители“: kept in companies.settings, on by default; the card shows and changes it.
  hasEmployees: z.boolean(),
  startDate: localDateSchema,
  // "Регистрирана на": optional, for a brand new company.
  registeredOn: localDateSchema.nullable(),
  // The company has records, so its start date does not change.
  startDateLocked: z.boolean(),
  version: z.int(),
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

// The body of PATCH /companies/{companyId}: the changed fields and the `version` the client read. A
// missing field is not changed. The start date changes only while the company has no records.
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

// The path parameter of the card of a company.
export const companyCardParamsSchema = z.object({ companyId: z.uuid({ error: 'Невалидна фирма' }) });

// The company in one transaction. The ЕИК is once in a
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

// A person with an access to the company: the name only, never the email (a member with chosen companies sees it too).
export const personWithAccessSchema = z.object({ userId: uuidSchema, fullName: z.string() });
export type PersonWithAccess = z.infer<typeof personWithAccessSchema>;

// A company of the list of the start screen of a workspace and of the sidebar: its name, ЕИК and city, and the people
// with an access to it („Хора с достъп“, „Достъп до фирмата“).
export const companyListItemSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  eik: z.string(),
  city: z.string().nullable(),
  people: z.array(personWithAccessSchema),
});
export type CompanyListItem = z.infer<typeof companyListItemSchema>;

// The search of the list: a part of the name in any case or of the ЕИК (`q`).
export const companyListQuerySchema = z.object({
  q: z.string().max(200).optional(),
});
export type CompanyListQuery = z.infer<typeof companyListQuerySchema>;

// The companies of the workspace the user has an access to, by name, all in one answer. The one read across the
// companies of a workspace (ADR-0005). Not a member of the workspace: 403.
export const listCompanies = {
  name: 'listCompanies',
  method: 'GET',
  path: '/workspaces/{workspaceId}/companies',
  module: 'companies',
  access: 'read',
  idempotencyKey: false,
  params: workspaceParamsSchema,
  query: companyListQuerySchema,
  response: z.object({ items: z.array(companyListItemSchema) }),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;
