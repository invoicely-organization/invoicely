// The access guard only says which access a request asks for; the role is read in the transaction of the work, not in
// one of its own, so the check and the work see the same data.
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
