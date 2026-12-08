import type { Finding } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mocks of the findings of a company (INV-84; in the registry since INV-222): the open ones and „Наред е“. The api
// answers these routes already, so they are not in enabled.ts. The finding is the one of the task: a company without
// city and postal code.
function finding(companyId: string, id: string): Finding {
  return {
    id,
    checkCode: 'company.missing-invoice-data',
    severity: 'warning',
    source: 'rule',
    status: 'open',
    message: 'Липсват данни за фактура: град, пощенски код',
    details: { missing: ['city', 'postalCode'] },
    entityType: 'company',
    entityId: companyId,
    period: null,
    version: 1,
    createdAt: '2026-11-30T08:00:00Z',
    updatedAt: '2026-11-30T08:00:00Z',
  };
}

const FINDING_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c05';

export const findingsHandlers = [
  http.get('*/api/v1/companies/:companyId/findings', ({ params }) =>
    HttpResponse.json({ items: [finding(String(params['companyId']), FINDING_ID)], nextCursor: null }),
  ),
  http.post('*/api/v1/companies/:companyId/findings/:findingId/dismiss', ({ params }) =>
    HttpResponse.json({ ...finding(String(params['companyId']), String(params['findingId'])), status: 'dismissed', version: 2 }),
  ),
];
