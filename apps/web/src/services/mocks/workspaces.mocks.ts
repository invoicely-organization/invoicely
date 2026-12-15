import type { Me, Workspace } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mocks of the user and his workspace: GET /me, GET and PATCH
// /workspaces/{workspaceId}. The api answers these routes already, so they are not in enabled.ts: `pnpm dev:mock` asks
// the real api. The data are those of the scenarios: Мария Тестова of "Кантора А".
export const MOCK_USER = { id: '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c01', fullName: 'Мария Тестова', email: 'maria@kantora-a.test' };
export const MOCK_WORKSPACE_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c02';

const me: Me = { ...MOCK_USER, workspaces: [{ id: MOCK_WORKSPACE_ID, name: 'Кантора А', own: true, creatorName: MOCK_USER.fullName, allCompanies: true, companyCount: 1 }] };

function workspace(id: string): Workspace {
  return { id, name: 'Кантора А', version: 1, updatedAt: '2026-11-30T08:00:00Z', updatedBy: { id: MOCK_USER.id, fullName: MOCK_USER.fullName } };
}

export const workspacesHandlers = [
  http.get('*/api/v1/me', () => HttpResponse.json(me)),
  http.get('*/api/v1/workspaces/:workspaceId', ({ params }) => HttpResponse.json(workspace(String(params['workspaceId'])))),
  http.patch('*/api/v1/workspaces/:workspaceId', ({ params }) =>
    HttpResponse.json({ ...workspace(String(params['workspaceId'])), version: 2 }),
  ),
];
