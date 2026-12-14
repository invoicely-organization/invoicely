import {
  getListInvitationsQueryKey,
  getListMembersQueryKey,
  useListInvitations,
  useListMembers,
} from './generated';
import type { ListInvitations200ItemsItem, ListMembers200ItemsItem } from './generated/model';

// The members and the pending invitations of a workspace: GET /workspaces/{workspaceId}/members
// and .../invitations through the generated client.
export type Member = ListMembers200ItemsItem;
export type PendingInvitation = ListInvitations200ItemsItem;

// The keys of a workspace start with ["workspace", workspaceId].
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
