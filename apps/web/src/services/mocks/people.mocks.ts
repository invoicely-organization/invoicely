import type { AcceptedInvitation, CreatedInvitation, Invitation, InvitationCard, Member } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import { MOCK_USER, MOCK_WORKSPACE_ID } from './workspaces.mocks';

// The mocks of the people of a workspace: the members and the change of their companies, the pending invitations,
// the invitation with its link, its card before the login, its cancel and its accept. The api answers these routes already, so they are not in
// enabled.ts. The data are those of the task: Георги Тестов is invited on 30.11.2026, valid until 07.12.2026.
const member: Member = { userId: MOCK_USER.id, fullName: MOCK_USER.fullName, email: MOCK_USER.email, allCompanies: true, companyIds: [], isSelf: true, canRemove: false, canRemoveAllCompanies: false };
const invitation: Invitation = {
  id: '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c03',
  email: 'georgi@testova.test',
  allCompanies: true,
  companyIds: [],
  expiresAt: '2026-12-07T08:00:00Z',
};
const created: CreatedInvitation = { ...invitation, link: 'https://app.invoicely.example/invitations/sample-token' };
const card: InvitationCard = {
  inviterName: MOCK_USER.fullName,
  workspaceName: MOCK_USER.fullName,
  email: invitation.email,
  allCompanies: true,
  companyNames: [],
  expiresAt: invitation.expiresAt,
};
const accepted: AcceptedInvitation = { workspaceId: MOCK_WORKSPACE_ID };

export const peopleHandlers = [
  http.get('*/api/v1/workspaces/:workspaceId/members', () => HttpResponse.json({ items: [member] })),
  http.put('*/api/v1/workspaces/:workspaceId/members/:userId/companies', () => HttpResponse.json(member)),
  http.delete('*/api/v1/workspaces/:workspaceId/members/:userId', () => new HttpResponse(null, { status: 204 })),
  http.get('*/api/v1/workspaces/:workspaceId/invitations', () => HttpResponse.json({ items: [invitation] })),
  http.post('*/api/v1/workspaces/:workspaceId/invitations', () => HttpResponse.json(created, { status: 201 })),
  http.delete('*/api/v1/workspaces/:workspaceId/invitations/:id', () => new HttpResponse(null, { status: 204 })),
  http.get('*/api/v1/invitations/:token', () => HttpResponse.json(card)),
  http.post('*/api/v1/invitations/:token/accept', () => HttpResponse.json(accepted)),
];
