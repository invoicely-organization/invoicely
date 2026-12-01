// entities/workspace: the user and his workspace ("Кантора"): the queries of GET /me and GET /workspaces/{id}.
export { currentWorkspace, useCurrentWorkspace, useMe, useWorkspace, workspaceKeys } from './workspace-queries';
export type { Me, MeWorkspace, Workspace } from './workspace-queries';
