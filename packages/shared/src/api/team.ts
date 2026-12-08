import { z } from 'zod';
import { INVITATION_ROLES, WORKSPACE_MEMBER_ROLES } from '../enums.ts';
import { emailSchema, momentSchema, REQUIRED_FIELD_MESSAGE, uuidSchema, workspaceParamsSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The team of a workspace: its members and its invitations (ADR-002 §9 "Кантора", ADR-004 "Покани"; INV-85), described
// as the api answers since M1 (INV-222).

export const memberSchema = z.object({
  userId: uuidSchema,
  fullName: z.string(),
  email: z.string(),
  role: z.enum(WORKSPACE_MEMBER_ROLES),
  // "създал кантората".
  isCreator: z.boolean(),
  // ADR-001 §4: the api says whether the user may remove this member; the screen only hides the button.
  canRemove: z.boolean(),
});
export type Member = z.infer<typeof memberSchema>;

// A pending invitation.
export const invitationSchema = z.object({
  id: uuidSchema,
  email: z.string(),
  role: z.enum(INVITATION_ROLES),
  expiresAt: momentSchema,
});
export type Invitation = z.infer<typeof invitationSchema>;

// The answer of the POST: the invitation with its link. The link has the token and is given only here, once: the
// database keeps only the hash.
export const createdInvitationSchema = invitationSchema.extend({ link: z.string() });
export type CreatedInvitation = z.infer<typeof createdInvitationSchema>;

export const acceptedInvitationSchema = z.object({ workspaceId: uuidSchema, role: z.enum(INVITATION_ROLES) });
export type AcceptedInvitation = z.infer<typeof acceptedInvitationSchema>;

// The body of POST /invitations. The email is the one field of the screen; the owner of a company (role company_owner
// with companyId) is invited only through the api (INV-85 К15).
export const createInvitationSchema = z
  .object({
    email: emailSchema,
    role: z.enum(INVITATION_ROLES, { error: 'Невалидна роля' }).default('accountant'),
    companyId: z.uuid({ error: 'Невалидна фирма' }).optional(),
  })
  .refine((b) => b.role !== 'company_owner' || b.companyId !== undefined, {
    path: ['companyId'],
    error: REQUIRED_FIELD_MESSAGE,
  });
export type CreateInvitationInput = z.input<typeof createInvitationSchema>;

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

// A removal, or leaving with one's own id. The last member and the creator with other members do not leave: 409
// CANNOT_LEAVE.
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
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'CANNOT_LEAVE'],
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

// The one who opens the link joins the workspace. The key is required as on every POST that creates a record; the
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
    'ALREADY_IN_WORKSPACE',
  ],
} as const satisfies ApiRoute;
