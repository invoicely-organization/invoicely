import { z } from 'zod';
import { momentSchema, REQUIRED_FIELD_MESSAGE, updatedBySchema, uuidSchema, workspaceParamsSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The user and his workspace, described as the api answers.

export const WORKSPACE_NAME_MAX = 200;

// GET /me: the user and the workspaces he is a member of: his own ones and those he was invited to (ADR-0002).
export const meSchema = z.object({
  id: uuidSchema,
  email: z.string(),
  fullName: z.string(),
  workspaces: z.array(
    z.object({
      id: uuidSchema,
      name: z.string(),
      // He created it: „Твоето пространство“, else „Поканен си“. It gives no right.
      own: z.boolean(),
      // A member with all companies sees every company of the workspace and manages it; else only his chosen ones.
      allCompanies: z.boolean(),
      // The companies of the workspace he has an access to.
      companyCount: z.int(),
    }),
  ),
});
export type Me = z.infer<typeof meSchema>;

export const workspaceSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  version: z.int(),
  updatedAt: momentSchema,
  // Who changed it last: only for a member with all companies.
  updatedBy: updatedBySchema.optional(),
});
export type Workspace = z.infer<typeof workspaceSchema>;

// The body of PATCH /workspaces/{workspaceId}: the new name and the `version` the client read, and the texts of
// the screen.
export const renameWorkspaceSchema = z.object({
  name: z
    .string({ error: REQUIRED_FIELD_MESSAGE })
    .trim()
    .min(1, { error: REQUIRED_FIELD_MESSAGE })
    .max(WORKSPACE_NAME_MAX, { error: 'До 200 знака' }),
  version: z.int({ error: REQUIRED_FIELD_MESSAGE }).positive(),
});
export type RenameWorkspaceInput = z.output<typeof renameWorkspaceSchema>;

// The first request after the registration creates the user and his own workspace, with him as its member with all
// companies; so does the first one after he was removed from every workspace of his own.
export const getMe = {
  name: 'getMe',
  method: 'GET',
  path: '/me',
  module: 'workspaces',
  access: 'read',
  idempotencyKey: false,
  response: meSchema,
  errors: ['FULL_NAME_MISSING'],
} as const satisfies ApiRoute;

export const getWorkspace = {
  name: 'getWorkspace',
  method: 'GET',
  path: '/workspaces/{workspaceId}',
  module: 'workspaces',
  access: 'read',
  idempotencyKey: false,
  params: workspaceParamsSchema,
  response: workspaceSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// An old `version` answers 409 VERSION_CONFLICT with the workspace in `details.current`.
export const renameWorkspace = {
  name: 'renameWorkspace',
  method: 'PATCH',
  path: '/workspaces/{workspaceId}',
  module: 'workspaces',
  access: 'write',
  idempotencyKey: false,
  params: workspaceParamsSchema,
  body: renameWorkspaceSchema,
  response: workspaceSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'VERSION_CONFLICT'],
} as const satisfies ApiRoute;
