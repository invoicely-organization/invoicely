import type { PeriodList } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mock of GET /companies/{companyId}/periods (INV-83): the example of the task. Today is 30.11.2026 and the start
// date is 01.09.2026, so the months are 09.2026 to 12.2026, each with „Счетоводство“ and „ДДС“, all open; the fiscal
// year is 2026, from 01.01.2026 to 31.12.2026.
const MONTHS = ['2026-09', '2026-10', '2026-11', '2026-12'] as const;

const periods: PeriodList = {
  items: MONTHS.flatMap((period) => [
    { kind: 'accounting' as const, period, lockedAt: null },
    { kind: 'vat' as const, period, lockedAt: null },
  ]),
  nextCursor: null,
  fiscalYears: [{ year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', status: 'open' }],
};

export const periodsHandlers = [http.get('*/api/v1/companies/:companyId/periods', () => HttpResponse.json(periods))];
