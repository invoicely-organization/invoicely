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

// For now the web works in one workspace: the first of GET /me.
export function currentWorkspace(me: Me | undefined): MeWorkspace | undefined {
  return me?.workspaces[0];
}

// The workspace of the user and whether he has none yet (GET /me answered with no workspace): then the list of the
// companies and the switcher of the firm show no firms rather than wait for them (one check for both).
export function useCurrentWorkspace() {
  const me = useMe();
  const workspaceId = currentWorkspace(me.data)?.id;
  return { me, workspaceId, noWorkspace: me.data !== undefined && workspaceId === undefined };
}

export function useWorkspace(workspaceId: string | undefined) {
  return useGetWorkspace(workspaceId ?? '', { query: { enabled: workspaceId !== undefined, staleTime: READ_ONCE } });
}
