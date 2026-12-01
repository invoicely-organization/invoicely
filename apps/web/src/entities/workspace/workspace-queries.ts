import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../shared/api';

// GET /api/v1/me and GET /api/v1/workspaces/{workspaceId} (ADR-002 §9). They are routes of M1, outside the registry of
// packages/shared until they move there (apps/api/src/common/contract M1_ROUTES), so their types are written here and
// they go through apiFetch, the one way to the api (ADR-001 §2).

export interface MeWorkspace {
  readonly id: string;
  readonly name: string;
  readonly role: string;
}

export interface Me {
  readonly id: string;
  readonly email: string;
  readonly fullName?: string;
  // Optional: an answer without it (an api before INV-80) means no workspace yet, and the screens still work.
  readonly workspaces?: readonly MeWorkspace[];
}

export interface Workspace {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly updatedAt: string;
  readonly updatedBy: { readonly id: string; readonly fullName: string };
}

// ADR-001 §4: ["me"] for the user, ["workspace", workspaceId] for the workspace.
export const workspaceKeys = {
  me: ['me'] as const,
  workspace: (workspaceId: string) => ['workspace', workspaceId] as const,
};

export function useMe() {
  return useQuery({ queryKey: workspaceKeys.me, queryFn: () => apiFetch<Me>('/api/v1/me') });
}

// v1: one person is in one workspace (ADR-004 "Регистрация и фирми" т. 5); it is the first of GET /me.
export function currentWorkspace(me: Me | undefined): MeWorkspace | undefined {
  return me?.workspaces?.[0];
}

// The workspace of the user and whether he has none yet (GET /me answered without `workspaces`): then the dashboard and
// the switcher of the firm show no firms rather than wait for them (INV-88; one check for both, the review of INV-90).
export function useCurrentWorkspace() {
  const me = useMe();
  const workspaceId = currentWorkspace(me.data)?.id;
  return { me, workspaceId, noWorkspace: me.data !== undefined && workspaceId === undefined };
}

export function useWorkspace(workspaceId: string | undefined) {
  return useQuery({
    queryKey: workspaceKeys.workspace(workspaceId ?? ''),
    queryFn: () => apiFetch<Workspace>(`/api/v1/workspaces/${encodeURIComponent(workspaceId ?? '')}`),
    enabled: workspaceId !== undefined,
  });
}
