import type { ChartAccount } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mock of GET /companies/{companyId}/chart-accounts (INV-83): a few accounts of the template of БАЛАНС
// (packages/db/reference/chart_templates.csv), with the example of the task, 503.
const accounts: readonly ChartAccount[] = [
  { id: '01a22ee6-b280-7000-8000-000000000101', code: '101', name: 'Основен капитал, изискващ регистрация', parentId: null, accountType: 'passive', napAccountCode: '101', analytics: 'none', isActive: true, isTechnical: false },
  { id: '01a22ee6-b280-7000-8000-000000000401', code: '401', name: 'Задължения към доставчици', parentId: null, accountType: 'passive', napAccountCode: '401', analytics: 'counterparty', isActive: true, isTechnical: false },
  { id: '01a22ee6-b280-7000-8000-000000000503', code: '503', name: 'Разплащателна сметка в основна валута', parentId: null, accountType: 'active', napAccountCode: '503', analytics: 'none', isActive: true, isTechnical: false },
  { id: '01a22ee6-b280-7000-8000-000000000601', code: '601', name: 'Разходи за материали', parentId: null, accountType: 'active', napAccountCode: '60105', analytics: 'none', isActive: true, isTechnical: false },
];

export const chartAccountsHandlers = [
  http.get('*/api/v1/companies/:companyId/chart-accounts', () => HttpResponse.json({ items: accounts, nextCursor: null })),
];
