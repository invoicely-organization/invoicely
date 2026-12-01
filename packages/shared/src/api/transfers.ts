import { z } from 'zod';
import { COMPANY_TRANSFER_STATUSES } from '../enums.ts';
import { companyParamsSchema, listOf, momentSchema, REQUIRED_FIELD_MESSAGE, uuidSchema, versionSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The move of a company into another workspace (INV-87; ADR-004 S12; ADR-003 §3 `company_transfers`). A member of the
// workspace of the company asks by the email of a member of the other workspace; a member of that workspace accepts or
// declines; a member of the first one may cancel while it is pending. ADR-002 §9 has the request and the acceptance;
// the decline, the cancel and the two lists are the routes the Agent notes of INV-87 propose, as no ADR names others.

// The messages of the move: the field `email` (400 VALIDATION_FAILED, the codes of `TRANSFER_EMAIL_CODES`) and the
// codes of the routes. The screen shows them as they come (ADR-001 §14).
export const TRANSFER_MESSAGES = {
  invalidEmail: 'Невалиден имейл',
  noWorkspace: 'Няма кантора с член с този имейл',
  sameWorkspace: 'Фирмата вече е в тази кантора',
  alreadyPending: 'Фирмата вече има чакаща заявка за преместване',
  notPending: 'Заявката вече не е активна',
  runningJobs: 'Фирмата има операция в ход. Опитай пак след края ѝ.',
  eikInWorkspace: 'В кантората вече има фирма с този ЕИК',
  notFound: 'Заявката не е намерена',
  changed: 'Заявката е променена. Нищо не е записано.',
} as const;

// The codes of the field `email` in `details.fields` of VALIDATION_FAILED: nobody with this email is a member of an open
// workspace; he is a member of the workspace the company is in already (INV-87 К2).
export const TRANSFER_EMAIL_CODES = {
  noWorkspace: 'NO_WORKSPACE_WITH_MEMBER',
  sameWorkspace: 'SAME_WORKSPACE',
} as const;

// The longest email (RFC 5321: 254 characters in a path).
const EMAIL_MAX = 254;

// The email of a member of the other workspace: required, an email. The api and the dialog check the same.
export const transferEmailSchema = z
  .string({ error: REQUIRED_FIELD_MESSAGE })
  .trim()
  .min(1, { error: REQUIRED_FIELD_MESSAGE, abort: true })
  .max(EMAIL_MAX, { error: TRANSFER_MESSAGES.invalidEmail, abort: true })
  .refine((v) => z.email().safeParse(v).success, { error: TRANSFER_MESSAGES.invalidEmail });

// A request to move a company: the company and the two workspaces by name, the email it was sent to and its state.
export const companyTransferSchema = z.object({
  id: uuidSchema,
  companyId: uuidSchema,
  companyName: z.string(),
  // "от Кантора А" (К4, К17): the workspace the company is in while the request is pending.
  fromWorkspaceName: z.string(),
  // "Чака приемане от ivan@kantora-b.test" (К1, К16): the email as it was typed.
  toEmail: z.string(),
  status: z.enum(COMPANY_TRANSFER_STATUSES),
  requestedAt: momentSchema,
  version: versionSchema,
});
export type CompanyTransfer = z.infer<typeof companyTransferSchema>;

export const createCompanyTransferSchema = z.object({ email: transferEmailSchema });
export type CreateCompanyTransfer = z.infer<typeof createCompanyTransferSchema>;

// The body of accept, decline and cancel: the version the user saw (ADR-002 §8 "Версия").
export const companyTransferActionSchema = z.object({ version: versionSchema });
export type CompanyTransferAction = z.infer<typeof companyTransferActionSchema>;

// The filter of the lists: one status, or every status without it.
export const companyTransferListQuerySchema = z.object({ status: z.enum(COMPANY_TRANSFER_STATUSES).optional() });

export const workspaceParamsSchema = z.object({ workspaceId: uuidSchema });
export const companyTransferParamsSchema = companyParamsSchema.extend({ transferId: uuidSchema });
export const workspaceTransferParamsSchema = workspaceParamsSchema.extend({ transferId: uuidSchema });

const IDEMPOTENCY_ERRORS = ['IDEMPOTENCY_KEY_REQUIRED', 'IDEMPOTENCY_KEY_REUSED'] as const;

// "Премести в друга кантора" (К1): a pending request to the workspace of the member with the email. The company has one
// pending request at a time (409 TRANSFER_ALREADY_PENDING).
export const createCompanyTransfer = {
  name: 'createCompanyTransfer',
  method: 'POST',
  path: '/companies/{companyId}/transfers',
  module: 'companies',
  access: 'write',
  idempotencyKey: true,
  params: companyParamsSchema,
  body: createCompanyTransferSchema,
  response: companyTransferSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'TRANSFER_ALREADY_PENDING', ...IDEMPOTENCY_ERRORS],
} as const satisfies ApiRoute;

// The requests of the company, newest first; "Данни на фирмата" reads the pending one (К16).
export const listCompanyTransfers = {
  name: 'listCompanyTransfers',
  method: 'GET',
  path: '/companies/{companyId}/transfers',
  module: 'companies',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  query: companyTransferListQuerySchema,
  response: listOf(companyTransferSchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// "Откажи заявката" (К8, К16): a member of the workspace of the company cancels the pending request.
export const cancelCompanyTransfer = {
  name: 'cancelCompanyTransfer',
  method: 'POST',
  path: '/companies/{companyId}/transfers/{transferId}/cancel',
  module: 'companies',
  access: 'write',
  idempotencyKey: true,
  params: companyTransferParamsSchema,
  body: companyTransferActionSchema,
  response: companyTransferSchema,
  status: 200,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'TRANSFER_NOT_PENDING', 'VERSION_CONFLICT', ...IDEMPOTENCY_ERRORS],
} as const satisfies ApiRoute;

// The requests to move a company INTO the workspace, oldest first: the rows of "Табло" (К4, К17).
export const listWorkspaceTransfers = {
  name: 'listWorkspaceTransfers',
  method: 'GET',
  path: '/workspaces/{workspaceId}/transfers',
  module: 'companies',
  access: 'read',
  idempotencyKey: false,
  params: workspaceParamsSchema,
  query: companyTransferListQuerySchema,
  response: listOf(companyTransferSchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// "Приеми" (К5, К6): in one transaction the company moves into the workspace, the members of the old one lose their
// accesses and the members of this one get theirs (ADR-004 S12 т. 3).
export const acceptCompanyTransfer = {
  name: 'acceptCompanyTransfer',
  method: 'POST',
  path: '/workspaces/{workspaceId}/transfers/{transferId}/accept',
  module: 'companies',
  access: 'write',
  idempotencyKey: true,
  params: workspaceTransferParamsSchema,
  body: companyTransferActionSchema,
  response: companyTransferSchema,
  status: 200,
  errors: [
    'VALIDATION_FAILED',
    'FORBIDDEN',
    'NOT_FOUND',
    'TRANSFER_NOT_PENDING',
    'VERSION_CONFLICT',
    'COMPANY_HAS_RUNNING_JOBS',
    'EIK_ALREADY_IN_WORKSPACE',
    ...IDEMPOTENCY_ERRORS,
  ],
} as const satisfies ApiRoute;

// "Откажи" (К7): a member of the workspace declines the request; the company stays where it is.
export const declineCompanyTransfer = {
  name: 'declineCompanyTransfer',
  method: 'POST',
  path: '/workspaces/{workspaceId}/transfers/{transferId}/decline',
  module: 'companies',
  access: 'write',
  idempotencyKey: true,
  params: workspaceTransferParamsSchema,
  body: companyTransferActionSchema,
  response: companyTransferSchema,
  status: 200,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'TRANSFER_NOT_PENDING', 'VERSION_CONFLICT', ...IDEMPOTENCY_ERRORS],
} as const satisfies ApiRoute;
