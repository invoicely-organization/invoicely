import { getGetMeQueryKey, getGetWorkspaceQueryKey, useGetMe, useGetWorkspace } from './generated';
import { READ_ONCE } from './query-client';
import type { GetMe200, GetMe200WorkspacesItem, GetWorkspace200 } from './generated/model';
import { startWorkspaceId } from './start-workspace';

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
// „Пространството“, and adds companies with „+“. A member with all companies manages it (ADR-0002); the api decides
// the same again.
export function managesWorkspace(workspace: MeWorkspace): boolean {
  return workspace.allCompanies;
}

// A workspace of the user as the frame shows it: its name, whether he created it („Твоето пространство“, it gives no
// rights), whether he manages it, and how many companies he sees in it.
export interface WorkspaceEntry {
  readonly id: string;
  readonly name: string;
  readonly own: boolean;
  readonly manages: boolean;
  readonly companies: number;
}

// The workspaces of GET /me, with the count of the companies GET /me gives, and the one that opens after the login.
export function useWorkspaces() {
  const me = useMe();
  const workspaces: WorkspaceEntry[] = (me.data?.workspaces ?? []).map((w) => ({
    id: w.id,
    name: w.name,
    own: w.own,
    manages: managesWorkspace(w),
    companies: w.companyCount,
  }));
  return { me, workspaces, startId: startWorkspaceId(workspaces) };
}

export function useWorkspace(workspaceId: string | undefined) {
  return useGetWorkspace(workspaceId ?? '', { query: { enabled: workspaceId !== undefined, staleTime: READ_ONCE } });
}
