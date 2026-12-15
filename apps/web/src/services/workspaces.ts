import { getGetMeQueryKey, getGetWorkspaceQueryKey, useGetMe, useGetWorkspace } from './generated';
import { READ_ONCE } from './query-client';
import type { GetMe200, GetMe200WorkspacesItem, GetWorkspace200 } from './generated/model';

// The user and his workspace: GET /me and GET /workspaces/{workspaceId} through the generated client.
export type Me = GetMe200;
export type MeWorkspace = GetMe200WorkspacesItem;
export type Workspace = GetWorkspace200;

// ["me"] for the user, ["workspace", workspaceId] for the workspace.
export const workspaceKeys = {
  me: getGetMeQueryKey(),
  workspace: (workspaceId: string) => getGetWorkspaceQueryKey(workspaceId),
};

// The user and his workspace are read once: a write that changes them marks them old itself.
export function useMe() {
  return useGetMe({ query: { staleTime: READ_ONCE } });
}

// The one place that decides from GET /me whether the user manages a workspace: sees „Хора и достъп“ and
// „Пространството“, and adds companies with „+“. Today every member GET /me lists has all the companies of the
// workspace (both roles); with ADR-0002 this becomes `workspace.allCompanies`.
export function managesWorkspace(workspace: MeWorkspace): boolean {
  return workspace.role === 'workspace_owner' || workspace.role === 'accountant';
}

// Whether the user created the workspace, only for „Твоето пространство“ or „Поканен си“; it gives no rights.
// Today the creator is the member `workspace_owner`.
export function isOwnWorkspace(workspace: MeWorkspace): boolean {
  return workspace.role === 'workspace_owner';
}

export function useWorkspace(workspaceId: string | undefined) {
  return useGetWorkspace(workspaceId ?? '', { query: { enabled: workspaceId !== undefined, staleTime: READ_ONCE } });
}
