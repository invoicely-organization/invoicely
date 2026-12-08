import type { Company } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import { MOCK_USER, MOCK_WORKSPACE_ID } from './workspaces.mocks';

// The mocks of a company (INV-82, INV-83; in the registry since INV-222): the creation, the card and its change. The
// api answers these routes already, so they are not in enabled.ts. The data are those of the scenarios: Фирма А ЕООД
// (a made-up ЕИК with a right check digit) of "Кантора А", from 01.09.2026.
function company(id: string, workspaceId: string): Company {
  return {
    id,
    workspaceId,
    eik: '204567893',
    name: 'Фирма А ЕООД',
    vatNumber: 'BG204567893',
    vatRegisteredFrom: '2024-03-01',
    street: 'ул. „Тестова“',
    streetNo: '1',
    city: 'София',
    postalCode: '1000',
    region: 'София-град',
    country: 'BG',
    phone: '+359 2 000 0000',
    email: 'office@firma-a.test',
    hasEmployees: true,
    startDate: '2026-09-01',
    registeredOn: null,
    startDateLocked: false,
    version: 1,
    role: 'accountant',
    updatedAt: '2026-11-30T08:00:00Z',
    updatedBy: { id: MOCK_USER.id, fullName: MOCK_USER.fullName },
  };
}

const NEW_COMPANY_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c04';

export const companiesHandlers = [
  http.post('*/api/v1/workspaces/:workspaceId/companies', ({ params }) =>
    HttpResponse.json(company(NEW_COMPANY_ID, String(params['workspaceId'])), { status: 201 }),
  ),
  http.get('*/api/v1/companies/:companyId', ({ params }) => HttpResponse.json(company(String(params['companyId']), MOCK_WORKSPACE_ID))),
  http.patch('*/api/v1/companies/:companyId', ({ params }) =>
    HttpResponse.json({ ...company(String(params['companyId']), MOCK_WORKSPACE_ID), version: 2 }),
  ),
];
