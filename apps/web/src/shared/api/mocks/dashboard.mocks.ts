import type { Dashboard, DashboardCompany, UpcomingDeadline } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mock of the dashboard „Табло“ (INV-88; ADR-001 §8): the seed „Кантора Табло“ of the E2E scenarios on 30.11.2026, a
// Monday. Фирма Червена ЕООД starts on 01.09.2026 with a VAT registration and nothing submitted (ДДС за 09.2026 passed on
// 14.10.2026, 47 days ago); Фирма Жълта ООД starts on 01.11.2026 without a city and a postal code (the warning
// „Липсват данни за фактура“) and without VAT; Фирма Зелена ЕООД starts on 01.11.2026 with VAT and all the data (ДДС за
// 11.2026 due 14.12.2026, in 14 days). The 7 days have no deadline; „По-късно“ has ДДС за 11.2026 of the two VAT
// companies and обр. 1 и обр. 6 за 11.2026 of the three (with employees), moved off 25.12.2026, an official holiday.

export const MOCK_DASHBOARD_IDS = {
  red: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0881',
  yellow: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0882',
  green: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0883',
} as const;

const NO_WORK = { blockingFindings: 0, criticalFindings: 0, warningFindings: 0, documentsToReview: 0 };

export const MOCK_DASHBOARD_RED: DashboardCompany = {
  companyId: MOCK_DASHBOARD_IDS.red,
  companyName: 'Фирма Червена ЕООД',
  eik: '999000113',
  role: 'accountant',
  state: 'red',
  nextAction: { kind: 'vat_return', period: '2026-09', dueDate: '2026-10-14', daysLeft: -47, ...NO_WORK },
};

export const MOCK_DASHBOARD_YELLOW: DashboardCompany = {
  companyId: MOCK_DASHBOARD_IDS.yellow,
  companyName: 'Фирма Жълта ООД',
  eik: '999000121',
  role: 'accountant',
  state: 'yellow',
  nextAction: { kind: 'findings', period: null, dueDate: null, daysLeft: null, ...NO_WORK, warningFindings: 1 },
};

export const MOCK_DASHBOARD_GREEN: DashboardCompany = {
  companyId: MOCK_DASHBOARD_IDS.green,
  companyName: 'Фирма Зелена ЕООД',
  eik: '999000139',
  role: 'accountant',
  state: 'green',
  nextAction: { kind: 'vat_return', period: '2026-11', dueDate: '2026-12-14', daysLeft: 14, ...NO_WORK },
};

const firm = (c: DashboardCompany) => ({ companyId: c.companyId, companyName: c.companyName });

export const MOCK_DASHBOARD_LATER: readonly UpcomingDeadline[] = [
  {
    ruleCode: 'vat_return',
    reminder: false,
    period: '2026-11',
    dueDate: '2026-12-14',
    daysLeft: 14,
    movedFrom: null,
    movedBecause: null,
    companyCount: 2,
    companies: [firm(MOCK_DASHBOARD_GREEN), firm(MOCK_DASHBOARD_RED)],
  },
  {
    ruleCode: 'nra_forms_1_6',
    reminder: false,
    period: '2026-11',
    dueDate: '2026-12-29',
    daysLeft: 29,
    movedFrom: '2026-12-25',
    movedBecause: 'holiday',
    companyCount: 3,
    companies: [firm(MOCK_DASHBOARD_GREEN), firm(MOCK_DASHBOARD_YELLOW), firm(MOCK_DASHBOARD_RED)],
  },
];

export const MOCK_DASHBOARD: Dashboard = {
  asOf: '2026-11-30T08:00:00Z',
  counts: { red: 1, yellow: 1, green: 1, total: 3 },
  today: [MOCK_DASHBOARD_RED, MOCK_DASHBOARD_YELLOW],
  week: [],
  later: [...MOCK_DASHBOARD_LATER],
  companies: { items: [MOCK_DASHBOARD_RED, MOCK_DASHBOARD_YELLOW, MOCK_DASHBOARD_GREEN], nextCursor: null },
};

// The dashboard of a workspace with these firms, each green without a next action unless it says otherwise: for the
// tests of other screens that only need the list of the firms (INV-211, INV-80, INV-210).
export function dashboardOf(
  companies: readonly (Pick<DashboardCompany, 'companyId' | 'companyName' | 'eik' | 'role'> & Partial<DashboardCompany>)[],
): Dashboard {
  const items: DashboardCompany[] = companies.map((c) => ({ state: 'green', nextAction: null, ...c }));
  const count = (state: DashboardCompany['state']) => items.filter((c) => c.state === state).length;
  return {
    asOf: '2026-11-30T08:00:00Z',
    counts: { red: count('red'), yellow: count('yellow'), green: count('green'), total: items.length },
    today: items.filter((c) => c.state !== 'green').slice(0, 10),
    week: [],
    later: [],
    companies: { items, nextCursor: null },
  };
}

export const dashboardHandlers = [http.get('*/api/v1/workspaces/:workspaceId/dashboard', () => HttpResponse.json(MOCK_DASHBOARD))];
