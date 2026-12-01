import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../shared/api';

// GET /api/v1/workspaces/{workspaceId}/members and .../invitations (ADR-002 §9, INV-85). Routes of M1, outside the
// registry of packages/shared until they move there (apps/api/src/common/contract M1_ROUTES), so their types are
// written here and they go through apiFetch (ADR-001 §2).

export interface Member {
  readonly userId: string;
  readonly fullName: string;
  readonly email: string;
  readonly role: string;
  // "създал кантората".
  readonly isCreator: boolean;
  // ADR-001 §4: the api says whether the user may remove this member; the screen only hides the button.
  readonly canRemove: boolean;
}

export interface PendingInvitation {
  readonly id: string;
  readonly email: string;
  readonly role: string;
  readonly expiresAt: string;
}

// ADR-001 §4: the keys of a workspace start with ["workspace", workspaceId].
export const teamKeys = {
  members: (workspaceId: string) => ['workspace', workspaceId, 'members'] as const,
  invitations: (workspaceId: string) => ['workspace', workspaceId, 'invitations'] as const,
};

export function useMembers(workspaceId: string) {
  return useQuery({
    queryKey: teamKeys.members(workspaceId),
    queryFn: () =>
      apiFetch<{ items: readonly Member[] }>(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/members`),
  });
}

export function usePendingInvitations(workspaceId: string) {
  return useQuery({
    queryKey: teamKeys.invitations(workspaceId),
    queryFn: () =>
      apiFetch<{ items: readonly PendingInvitation[] }>(
        `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/invitations`,
      ),
  });
}
