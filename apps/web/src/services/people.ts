import {
  getListInvitationsQueryKey,
  getListMembersQueryKey,
  useGetInvitationCard,
  useListInvitations,
  useListMembers,
} from './generated';
import type { GetInvitationCard200, ListInvitations200ItemsItem, ListMembers200ItemsItem } from './generated/model';

// The members and the pending invitations of a workspace: GET /workspaces/{workspaceId}/members
// and .../invitations through the generated client, each with its companies (`allCompanies` or `companyIds`). Only a
// member with all companies reads them. The card of the link of an invitation, before the login: GET /invitations/{token}.
export type Member = ListMembers200ItemsItem;
export type PendingInvitation = ListInvitations200ItemsItem;
export type InvitationCard = GetInvitationCard200;
// The companies of a member or of an invitation as the api sends and takes them: all, or those of `companyIds`.
export type MemberCompanies = Pick<Member, 'allCompanies' | 'companyIds'>;

// The keys of a workspace start with ["workspace", workspaceId].
export const peopleKeys = {
  members: (workspaceId: string) => getListMembersQueryKey(workspaceId),
  invitations: (workspaceId: string) => getListInvitationsQueryKey(workspaceId),
};

export function useMembers(workspaceId: string) {
  return useListMembers(workspaceId);
}

export function usePendingInvitations(workspaceId: string) {
  return useListInvitations(workspaceId);
}

// The card of an invitation is read once: a refusal (unknown, used, cancelled, expired) is shown, not repeated. The
// token comes from the address as it was typed, so it is encoded for the path.
export function useInvitationCard(token: string) {
  return useGetInvitationCard(encodeURIComponent(token), { query: { retry: false, staleTime: Infinity } });
}
