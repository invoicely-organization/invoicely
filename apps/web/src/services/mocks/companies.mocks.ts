import type { Company, CompanyListItem } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import { MOCK_USER, MOCK_WORKSPACE_ID } from './workspaces.mocks';

// The mocks of a company: the list of the workspace, the creation, the
// card and its change. The
// api answers these routes already, so they are not in enabled.ts. The data are those of the scenarios: Фирма А ЕООД
// (a made-up ЕИК with a right check digit) in the workspace of Мария Тестова, from 01.09.2026.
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
    updatedAt: '2026-11-30T08:00:00Z',
    updatedBy: { id: MOCK_USER.id, fullName: MOCK_USER.fullName },
  };
}

const NEW_COMPANY_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c04';

// The companies of the workspace, by name, each with the people who have an access to it.
const people = [{ userId: MOCK_USER.id, fullName: MOCK_USER.fullName }];
export const MOCK_COMPANY_LIST: readonly CompanyListItem[] = [
  { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0881', name: 'Фирма А ЕООД', eik: '204567893', city: 'София', people },
  { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0882', name: 'Фирма Б ООД', eik: '999000121', city: 'Пловдив', people },
  { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0883', name: 'Фирма В ЕООД', eik: '999000139', city: null, people },
];

// The search of the list, as the api does it: a part of the name in any case or a part of the ЕИК.
function matches(company: CompanyListItem, q: string): boolean {
  const query = q.trim().toLocaleLowerCase('bg');
  return query === '' || company.name.toLocaleLowerCase('bg').includes(query) || company.eik.includes(query);
}

export const companiesHandlers = [
  http.get('*/api/v1/workspaces/:workspaceId/companies', ({ request }) => {
    const q = new URL(request.url).searchParams.get('q') ?? '';
    return HttpResponse.json({ items: MOCK_COMPANY_LIST.filter((c) => matches(c, q)) });
  }),
  http.post('*/api/v1/workspaces/:workspaceId/companies', ({ params }) =>
    HttpResponse.json(company(NEW_COMPANY_ID, String(params['workspaceId'])), { status: 201 }),
  ),
  http.get('*/api/v1/companies/:companyId', ({ params }) => HttpResponse.json(company(String(params['companyId']), MOCK_WORKSPACE_ID))),
  http.patch('*/api/v1/companies/:companyId', ({ params }) =>
    HttpResponse.json({ ...company(String(params['companyId']), MOCK_WORKSPACE_ID), version: 2 }),
  ),
];
