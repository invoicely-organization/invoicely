// workspaces (L0): owns users, workspaces, workspace_members, invitations, company_access; uses audit.
// Why: ADR-011 Модули и собственост на данните. So far GET /me (the user, his workspaces and his role; the first request
// after the registration creates the user, the workspace and the owner membership in one transaction, INV-80),
// GET, PATCH /workspaces/{workspaceId} (the name of the workspace), the access to a company (company_access: granted
// when a company is created, INV-82) and the access guard of the routes under /companies/{companyId}. Import it only
// through this file.
export { WorkspacesModule } from './workspaces.module.js';
export { WorkspacesService } from './workspaces.service.js';
export { CompanyAccessGuard } from './company-access.guard.js';
export { noCompanyAccess, noWorkspaceAccess } from './access-errors.js';
export * as workspacesQueries from './workspaces.queries.js';
export type { MeResponse } from './workspaces.controller.js';
export type { Me, WorkspaceView } from './workspaces.service.js';
export type { CompanyAccessRole } from './workspaces.queries.js';
