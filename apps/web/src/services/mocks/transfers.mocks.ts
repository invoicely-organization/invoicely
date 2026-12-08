import { type CompanyTransfer, createCompanyTransferSchema } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mocks of the move of a company into another workspace (INV-87): the request, its cancel, the two lists, the
// accept and the decline. The requests are kept in memory: a request of a company answers its list and the list of
// "Кантора Б" until it is answered. The data are those of the task: Фирма А ЕООД of "Кантора А" to
// ivan@kantora-b.test, asked on 30.11.2026 at 10:15 Sofia time.
const REQUESTED_AT = '2026-11-30T08:15:00Z';
const transfers = new Map<string, CompanyTransfer>();

function newId(): string {
  return crypto.randomUUID();
}

function answered(id: string, status: CompanyTransfer['status']) {
  const found = transfers.get(id);
  if (found === undefined) {
    return HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'Заявката не е намерена' } }, { status: 404 });
  }
  const next = { ...found, status, version: found.version + 1 };
  transfers.set(id, next);
  return HttpResponse.json(next);
}

export const transfersHandlers = [
  http.post('*/api/v1/companies/:companyId/transfers', async ({ params, request }) => {
    const body = createCompanyTransferSchema.safeParse(await request.json());
    const email = body.success ? body.data.email : 'ivan@kantora-b.test';
    const created: CompanyTransfer = {
      id: newId(),
      companyId: String(params['companyId']),
      companyName: 'Фирма А ЕООД',
      fromWorkspaceName: 'Кантора А',
      toEmail: email,
      status: 'pending',
      requestedAt: REQUESTED_AT,
      version: 1,
    };
    transfers.set(created.id, created);
    return HttpResponse.json(created, { status: 201 });
  }),
  http.get('*/api/v1/companies/:companyId/transfers', ({ params }) =>
    HttpResponse.json({
      items: [...transfers.values()].filter((t) => t.companyId === params['companyId'] && t.status === 'pending'),
      nextCursor: null,
    }),
  ),
  http.post('*/api/v1/companies/:companyId/transfers/:transferId/cancel', ({ params }) =>
    answered(String(params['transferId']), 'cancelled'),
  ),
  http.get('*/api/v1/workspaces/:workspaceId/transfers', () =>
    HttpResponse.json({ items: [...transfers.values()].filter((t) => t.status === 'pending'), nextCursor: null }),
  ),
  http.post('*/api/v1/workspaces/:workspaceId/transfers/:transferId/accept', ({ params }) =>
    answered(String(params['transferId']), 'accepted'),
  ),
  http.post('*/api/v1/workspaces/:workspaceId/transfers/:transferId/decline', ({ params }) =>
    answered(String(params['transferId']), 'declined'),
  ),
];
