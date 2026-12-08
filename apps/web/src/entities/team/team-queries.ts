import {
  getListInvitationsQueryKey,
  getListMembersQueryKey,
  useListInvitations,
  useListMembers,
} from '../../shared/api/generated';
import type { ListInvitations200ItemsItem, ListMembers200ItemsItem } from '../../shared/api/generated/model';

// The members and the pending invitations of a workspace (ADR-002 §9, INV-85): GET /workspaces/{workspaceId}/members
// and .../invitations through the generated client (ADR-001 §4; in the registry since INV-222).
export type Member = ListMembers200ItemsItem;
export type PendingInvitation = ListInvitations200ItemsItem;

// ADR-001 §4: the keys of a workspace start with ["workspace", workspaceId].
export const teamKeys = {
  members: (workspaceId: string) => getListMembersQueryKey(workspaceId),
  invitations: (workspaceId: string) => getListInvitationsQueryKey(workspaceId),
};

export function useMembers(workspaceId: string) {
  return useListMembers(workspaceId);
}

export function usePendingInvitations(workspaceId: string) {
  return useListInvitations(workspaceId);
}
