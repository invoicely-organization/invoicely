// workspaces (L0): owns users, workspaces, workspace_members, invitations, company_access; uses audit.
// Why: ADR-011 Модули и собственост на данните. GET /me (the user, his workspaces and his role; the first request
// after the registration creates the user, the workspace and the owner membership in one transaction, INV-80; a user
// left with no workspace and no access gets a new one), GET, PATCH /workspaces/{workspaceId} (the name of the
// workspace), and the team (INV-85): the members and their removal, the invitations (made, listed, cancelled,
// accepted), the access of a user to a company (company_access) and `grantNewCompanyAccess` for module companies.
// Import it only through this file.
export { WorkspacesModule } from './workspaces.module.js';
export { WorkspacesService } from './workspaces.service.js';
export type { MeResponse } from './workspaces.controller.js';
export type {
  AcceptedInvitation,
  CreatedInvitation,
  InvitationView,
  Me,
  MemberView,
  WorkspaceView,
} from './workspaces.service.js';
