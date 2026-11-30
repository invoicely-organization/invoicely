// workspaces (L0): owns users, workspaces, workspace_members, invitations, company_access; uses audit.
// Why: ADR-011 Модули и собственост на данните. So far only GET /me (the user from the checked token); import it only
// through this file.
export { WorkspacesModule } from './workspaces.module.js';
export type { MeResponse } from './workspaces.controller.js';
