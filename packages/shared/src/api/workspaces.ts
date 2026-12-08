import { z } from 'zod';
import { WORKSPACE_MEMBER_ROLES } from '../enums.ts';
import { momentSchema, REQUIRED_FIELD_MESSAGE, updatedBySchema, uuidSchema, workspaceParamsSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The user and his workspace (ADR-002 §9 "Профил", "Кантора"; INV-80), described as the api answers since M1 (INV-222).

export const WORKSPACE_NAME_MAX = 200;

// GET /me: the user, his workspaces and his role in each.
export const meSchema = z.object({
  id: uuidSchema,
  email: z.string(),
  fullName: z.string(),
  workspaces: z.array(z.object({ id: uuidSchema, name: z.string(), role: z.enum(WORKSPACE_MEMBER_ROLES) })),
});
export type Me = z.infer<typeof meSchema>;

export const workspaceSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  version: z.int(),
  updatedAt: momentSchema,
  updatedBy: updatedBySchema,
});
export type Workspace = z.infer<typeof workspaceSchema>;

// The body of PATCH /workspaces/{workspaceId}: the new name and the `version` the client read (ADR-002 §8). The
// messages are the texts of INV-80 К11.
export const renameWorkspaceSchema = z.object({
  name: z
    .string({ error: REQUIRED_FIELD_MESSAGE })
    .trim()
    .min(1, { error: REQUIRED_FIELD_MESSAGE })
    .max(WORKSPACE_NAME_MAX, { error: 'До 200 знака' }),
  version: z.int({ error: REQUIRED_FIELD_MESSAGE }).positive(),
});
export type RenameWorkspaceInput = z.output<typeof renameWorkspaceSchema>;

// The first request after the registration creates the user, his workspace and the owner membership (INV-80).
export const getMe = {
  name: 'getMe',
  method: 'GET',
  path: '/me',
  module: 'workspaces',
  access: 'read',
  idempotencyKey: false,
  response: meSchema,
  errors: [],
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
