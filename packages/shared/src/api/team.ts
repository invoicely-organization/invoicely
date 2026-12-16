import { z } from 'zod';
import { emailSchema, momentSchema, uuidSchema, workspaceParamsSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The members of a workspace and its invitations, described as the api answers.

export const memberSchema = z.object({
  userId: uuidSchema,
  fullName: z.string(),
  email: z.string(),
  // Every company of the workspace, also the future ones, and managing the workspace (ADR-0002).
  allCompanies: z.boolean(),
  // His chosen companies; empty with all companies.
  companyIds: z.array(uuidSchema),
  // The member is the user himself: „(ти)“.
  isSelf: z.boolean(),
  // The api says whether the user may remove this member; the screen only hides the button.
  canRemove: z.boolean(),
  // Whether „Всички фирми“ may be taken away from him: not from the last member with all companies, whose box is locked
  // („Някой трябва да управлява пространството“).
  canRemoveAllCompanies: z.boolean(),
});
export type Member = z.infer<typeof memberSchema>;

// A pending invitation: the invitee joins with all companies or with the chosen ones (`companyIds`, empty with all).
export const invitationSchema = z.object({
  id: uuidSchema,
  email: z.string(),
  allCompanies: z.boolean(),
  companyIds: z.array(uuidSchema),
  expiresAt: momentSchema,
});
export type Invitation = z.infer<typeof invitationSchema>;

// The answer of the POST: the invitation with its link. The link has the token and is given only here, once: the
// database keeps only the hash.
export const createdInvitationSchema = invitationSchema.extend({ link: z.string() });
export type CreatedInvitation = z.infer<typeof createdInvitationSchema>;

// The workspace he joined, to open it.
export const acceptedInvitationSchema = z.object({ workspaceId: uuidSchema });
export type AcceptedInvitation = z.infer<typeof acceptedInvitationSchema>;

// All companies take no list of companies.
const ALL_WITHOUT_LIST = '„Всички фирми“ е без избрани фирми.';

// The chosen companies, each once.
const companyIdsSchema = z
  .array(z.uuid({ error: 'Невалидна фирма' }))
  .default([])
  .transform((ids) => [...new Set(ids)]);

// The body of POST /invitations: the email of the invitee and his scope, all companies or at least one chosen company
// (each once). That the companies are of the workspace is the access rule's check (api).
export const createInvitationSchema = z
  .object({
    email: emailSchema,
    allCompanies: z.boolean({ error: 'Избери „Всички фирми“ или „Избрани фирми“.' }),
    companyIds: companyIdsSchema,
  })
  .superRefine((value, ctx) => {
    if (!value.allCompanies && value.companyIds.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['companyIds'], message: 'Избери поне една фирма.' });
    }
    if (value.allCompanies && value.companyIds.length > 0) {
      ctx.addIssue({ code: 'custom', path: ['companyIds'], message: ALL_WITHOUT_LIST });
    }
  });
export type CreateInvitationInput = z.input<typeof createInvitationSchema>;

// The body of PUT .../members/{userId}/companies: all companies, or the chosen ones (none: the member stays, without
// companies, and gets his companies checked one by one). That the companies are of the workspace is the access rule's
// check (api).
export const changeMemberCompaniesSchema = z
  .object({
    allCompanies: z.boolean({ error: 'Избери „Всички фирми“ или фирмите.' }),
    companyIds: companyIdsSchema,
  })
  .superRefine((value, ctx) => {
    if (value.allCompanies && value.companyIds.length > 0) {
      ctx.addIssue({ code: 'custom', path: ['companyIds'], message: ALL_WITHOUT_LIST });
    }
  });
export type ChangeMemberCompaniesInput = z.input<typeof changeMemberCompaniesSchema>;

// The card of the link of an invitation before the login: who invites (his name), the name of the workspace, the
// email of the invitation (fixed in the registration) and the names of its companies (empty with all). No other
// company, member or email of the workspace.
export const invitationCardSchema = z.object({
  inviterName: z.string(),
  workspaceName: z.string(),
  email: z.string(),
  allCompanies: z.boolean(),
  companyNames: z.array(z.string()),
  expiresAt: momentSchema,
});
export type InvitationCard = z.infer<typeof invitationCardSchema>;

export const memberParamsSchema = workspaceParamsSchema.extend({ userId: z.uuid({ error: 'Невалиден член' }) });
export const invitationParamsSchema = workspaceParamsSchema.extend({ id: z.uuid({ error: 'Невалидна покана' }) });
// The token of the link of an invitation.
export const invitationTokenParamsSchema = z.object({
  token: z.string().min(1, { error: 'Невалидна покана' }).max(200, { error: 'Невалидна покана' }),
});

// The members of the workspace. One page, without a cursor.
export const listMembers = {
  name: 'listMembers',
  method: 'GET',
  path: '/workspaces/{workspaceId}/members',
  module: 'workspaces',
  access: 'read',
  idempotencyKey: false,
  params: workspaceParamsSchema,
  response: z.object({ items: z.array(memberSchema) }),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// The removal of another member, only by a member with all companies. Nobody removes himself (409 CANNOT_LEAVE), and the
// last member with all companies stays (409 LAST_ALL_COMPANIES_MEMBER).
export const removeMember = {
  name: 'removeMember',
  method: 'DELETE',
  path: '/workspaces/{workspaceId}/members/{userId}',
  module: 'workspaces',
  access: 'write',
  idempotencyKey: false,
  params: memberParamsSchema,
  response: z.undefined(),
  status: 204,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'CANNOT_LEAVE', 'LAST_ALL_COMPANIES_MEMBER'],
} as const satisfies ApiRoute;

// The companies of a member, his own too, only by a member with all companies: the whole new scope, so a repeat changes
// nothing. Answers the member as he is after the change. Taking „all companies“ away from the last member with them is
// 409 LAST_ALL_COMPANIES_MEMBER with its text; a company of another workspace is 400 VALIDATION_FAILED.
export const changeMemberCompanies = {
  name: 'changeMemberCompanies',
  method: 'PUT',
  path: '/workspaces/{workspaceId}/members/{userId}/companies',
  module: 'workspaces',
  access: 'write',
  idempotencyKey: false,
  params: memberParamsSchema,
  body: changeMemberCompaniesSchema,
  response: memberSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'LAST_ALL_COMPANIES_MEMBER'],
} as const satisfies ApiRoute;

// The pending invitations. One page, without a cursor.
export const listInvitations = {
  name: 'listInvitations',
  method: 'GET',
  path: '/workspaces/{workspaceId}/invitations',
  module: 'workspaces',
  access: 'read',
  idempotencyKey: false,
  params: workspaceParamsSchema,
  response: z.object({ items: z.array(invitationSchema) }),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// The link is shown once, so the same key again is 409 IDEMPOTENCY_KEY_REUSED, not the first answer.
export const createInvitation = {
  name: 'createInvitation',
  method: 'POST',
  path: '/workspaces/{workspaceId}/invitations',
  module: 'workspaces',
  access: 'write',
  idempotencyKey: true,
  params: workspaceParamsSchema,
  body: createInvitationSchema,
  response: createdInvitationSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'IDEMPOTENCY_KEY_REQUIRED', 'IDEMPOTENCY_KEY_REUSED', 'ALREADY_MEMBER'],
} as const satisfies ApiRoute;

// „Отмени“.
export const cancelInvitation = {
  name: 'cancelInvitation',
  method: 'DELETE',
  path: '/workspaces/{workspaceId}/invitations/{id}',
  module: 'workspaces',
  access: 'write',
  idempotencyKey: false,
  params: invitationParamsSchema,
  response: z.undefined(),
  status: 204,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND'],
} as const satisfies ApiRoute;

// The link opened before the login, without one: the token is the access. An unknown token is 404; a used, cancelled
// or expired invitation is 409 INVITATION_UNAVAILABLE with its text.
export const getInvitationCard = {
  name: 'getInvitationCard',
  method: 'GET',
  path: '/invitations/{token}',
  module: 'workspaces',
  access: 'read',
  idempotencyKey: false,
  params: invitationTokenParamsSchema,
  response: invitationCardSchema,
  errors: ['VALIDATION_FAILED', 'NOT_FOUND', 'INVITATION_UNAVAILABLE'],
} as const satisfies ApiRoute;

// The one who opens the link joins the workspace and keeps his own. The key is required as on every POST that creates a record; the
// repeat is safe without keeping the answer, because the invitation is used once.
export const acceptInvitation = {
  name: 'acceptInvitation',
  method: 'POST',
  path: '/invitations/{token}/accept',
  module: 'workspaces',
  access: 'write',
  idempotencyKey: true,
  params: invitationTokenParamsSchema,
  response: acceptedInvitationSchema,
  status: 200,
  errors: [
    'VALIDATION_FAILED',
    'FORBIDDEN',
    'NOT_FOUND',
    'IDEMPOTENCY_KEY_REQUIRED',
    'INVITATION_UNAVAILABLE',
    'ALREADY_MEMBER',
    'FULL_NAME_MISSING',
  ],
} as const satisfies ApiRoute;
