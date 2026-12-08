// workspaces (L0): owns users, workspaces, workspace_members, invitations, company_access; uses audit.
// Why: ADR-011 Модули и собственост на данните. GET /me (the user, his workspaces and his role; the first request
// after the registration creates the user, the workspace and the owner membership in one transaction, INV-80; a user
// left with no workspace and no access gets a new one), GET, PATCH /workspaces/{workspaceId} (the name of the
// workspace), the access to a company (company_access: granted when a company is created, INV-82, and when an
// invitation is accepted, and to the members of the workspace a company moves into, INV-87; revoked when a member is
// removed and from the old workspace of a moved company), the access guard of the routes under /companies/{companyId}
// (INV-221: it says which access the request asks for; the role is read in the transaction of the work, by Database of
// common/db, not in one of its own), and the team (INV-85): the members and their removal, the invitations (made,
// listed, cancelled, accepted). The first GET /me of a day starts the work of the day (DailyWork of common/jobs,
// INV-221). Import it only through this file.
export { WorkspacesModule } from './workspaces.module.js';
export { WorkspacesService } from './workspaces.service.js';
export { CompanyAccessGuard } from './company-access.guard.js';
export { noCompanyAccess, noWorkspaceAccess } from './access-errors.js';
export * as workspacesQueries from './workspaces.queries.js';
export type { MeResponse } from './workspaces.controller.js';
export type {
  AcceptedInvitation,
  CreatedInvitation,
  InvitationView,
  Me,
  MemberView,
  WorkspaceView,
} from './workspaces.service.js';
export type { CompanyAccessRole } from './workspaces.queries.js';
