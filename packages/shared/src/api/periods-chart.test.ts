// INV-83 "Фирмата тръгва от датата на старт: периоди и сметкоплан": the two read-only routes of the registry
// (К2, К3, К5, К14, К15) and the code of a locked start date (К8).
import { describe, expect, test } from 'vitest';
import { chartAccountSchema, listChartAccounts } from './chart.ts';
import { ERROR_STATUS } from './errors.ts';
import { listPeriods, periodListSchema } from './periods.ts';
import { routes } from './routes.ts';

describe('the routes of INV-83', () => {
  test('К15: GET /companies/{companyId}/periods and /chart-accounts are in the registry and answer 403 without access', () => {
    expect(listPeriods).toMatchObject({ method: 'GET', path: '/companies/{companyId}/periods', module: 'periods', access: 'read' });
    expect(listChartAccounts).toMatchObject({ method: 'GET', path: '/companies/{companyId}/chart-accounts', module: 'chart', access: 'read' });
    expect(routes).toContain(listPeriods);
    expect(routes).toContain(listChartAccounts);
    expect(listPeriods.errors).toContain('FORBIDDEN');
    expect(listChartAccounts.errors).toContain('FORBIDDEN');
    expect(ERROR_STATUS.FORBIDDEN).toBe(403);
  });

  test('К14: the registry has no route that writes the chart of accounts', () => {
    const chartRoutes = routes.filter((r) => r.path.includes('/chart-accounts'));
    expect(chartRoutes.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /companies/{companyId}/chart-accounts']);
    expect(chartRoutes.every((r) => r.access === 'read')).toBe(true);
  });

  test('К8: a locked start date is 422 START_DATE_LOCKED (ADR-005 §1, ADR-002 §9)', () => {
    expect(ERROR_STATUS.START_DATE_LOCKED).toBe(422);
  });
});

describe('the answers', () => {
  test('К2, К3: the months with their kind, open, and the fiscal year 2026 from 01.01.2026 to 31.12.2026', () => {
    const body = {
      items: [
        { kind: 'accounting', period: '2026-09', lockedAt: null },
        { kind: 'vat', period: '2026-09', lockedAt: null },
      ],
      nextCursor: null,
      fiscalYears: [{ year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', status: 'open' }],
    };
    expect(periodListSchema.parse(body)).toEqual(body);
    expect(periodListSchema.safeParse({ ...body, items: [{ kind: 'payroll', period: '2026-09', lockedAt: null }] }).success).toBe(false);
    expect(periodListSchema.safeParse({ ...body, items: [{ kind: 'vat', period: '2026-13', lockedAt: null }] }).success).toBe(false);
  });

  test('К5: an account has a code, a name, a kind and a code by НАП of 3 to 5 digits (503, активна)', () => {
    const account = {
      id: '01a22ee6-b313-7000-8000-000000000503',
      code: '503',
      name: 'Разплащателна сметка в основна валута',
      parentId: null,
      accountType: 'active',
      napAccountCode: '503',
      analytics: 'none',
      isActive: true,
      isTechnical: false,
    };
    expect(chartAccountSchema.parse(account)).toEqual(account);
    expect(chartAccountSchema.safeParse({ ...account, napAccountCode: '60105' }).success).toBe(true); // 601 -> 60105
    expect(chartAccountSchema.safeParse({ ...account, napAccountCode: '50' }).success).toBe(false);
    expect(chartAccountSchema.safeParse({ ...account, accountType: 'other' }).success).toBe(false);
  });
});
