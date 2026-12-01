import type { CompanyState, DeadlineItem, DeadlineList, TaskItem, TaskList } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import { withoutKey } from './common';

// The mocks of the deadlines, the tasks and the state of a company and of „Провери сега“ (INV-86). The example of the
// task: today is 30.11.2026, the company starts on 01.09.2026, has a VAT registration and employees. The deadlines go
// from 09.2026 to 3 months ahead (28.02.2027), each with the days the server counts from today; a deadline on a
// non-working day is moved (14.11.2026 is a Saturday: 16.11.2026; 25.12.2026 to 28.12.2026 are non-working: 29.12.2026).
// The job of a refresh is answered by the tests themselves (GET /jobs/{jobId} is the mock of the extraction).

function deadline(n: number, ruleCode: DeadlineItem['ruleCode'], period: string, dueDate: string, daysLeft: number): DeadlineItem {
  const urgency = daysLeft < 0 ? 'overdue' : daysLeft <= 3 ? 'due_soon' : null;
  return { id: `0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d8${String(n).padStart(3, '0')}`, ruleCode, period, dueDate, daysLeft, urgency };
}

export const MOCK_DEADLINES: readonly DeadlineItem[] = [
  deadline(1, 'vat_return', '2026-09', '2026-10-14', -47),
  deadline(2, 'nra_forms_1_6', '2026-09', '2026-10-26', -35),
  deadline(3, 'vat_return', '2026-10', '2026-11-16', -14),
  deadline(4, 'nra_forms_1_6', '2026-10', '2026-11-25', -5),
  deadline(5, 'vat_return', '2026-11', '2026-12-14', 14),
  deadline(6, 'nra_forms_1_6', '2026-11', '2026-12-29', 29),
  deadline(7, 'vat_return', '2026-12', '2027-01-14', 45),
  deadline(8, 'nra_forms_1_6', '2026-12', '2027-01-25', 56),
  deadline(9, 'vat_return', '2027-01', '2027-02-15', 77),
  deadline(10, 'nra_forms_1_6', '2027-01', '2027-02-25', 87),
];

export const MOCK_DEADLINE_LIST: DeadlineList = {
  items: [...MOCK_DEADLINES],
  nextCursor: null,
  reminders: [
    { ruleCode: 'cit_annual_return', period: '2026-12', dueDate: '2027-06-30' },
    { ruleCode: 'annual_financial_statements', period: '2026-12', dueDate: '2027-09-30' },
    { ruleCode: 'cit_quarterly_advance', period: '2027-03', dueDate: '2027-04-15' },
    { ruleCode: 'nssi_appendix_9', period: null, dueDate: null },
  ],
};

function deadlineTask(d: DeadlineItem, n: number): TaskItem {
  return {
    id: `0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9${String(n).padStart(3, '0')}`,
    kind: 'deadline',
    priority: 'high',
    period: d.period,
    dueDate: d.dueDate,
    daysLeft: d.daysLeft,
    urgency: d.urgency,
    ruleCode: d.ruleCode,
    checkCode: null,
    message: null,
    severity: null,
  };
}

// The open tasks in the order of ADR-010: the deadlines by due date, the finding without a due date last.
export const MOCK_TASK_LIST: TaskList = {
  items: [
    ...MOCK_DEADLINES.map((d, i) => deadlineTask(d, i + 1)),
    {
      id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9100',
      kind: 'finding',
      priority: 'low',
      period: null,
      dueDate: null,
      daysLeft: null,
      urgency: null,
      ruleCode: null,
      checkCode: 'company.missing-invoice-data',
      message: 'Липсват данни за фактура: град, пощенски код',
      severity: 'warning',
    },
  ],
  nextCursor: null,
};

// The last check at 30.11.2026, 14:05 in Sofia; no refresh is running.
export const MOCK_COMPANY_STATE: CompanyState = { refreshedAt: '2026-11-30T12:05:00Z', refreshJobId: null };

export const MOCK_REFRESH_JOB_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9200';

const COMPANY = '*/api/v1/companies/:companyId';

export const tasksHandlers = [
  http.get(`${COMPANY}/deadlines`, () => HttpResponse.json(MOCK_DEADLINE_LIST)),
  http.get(`${COMPANY}/tasks`, () => HttpResponse.json(MOCK_TASK_LIST)),
  http.get(`${COMPANY}/state`, () => HttpResponse.json(MOCK_COMPANY_STATE)),
  http.post(`${COMPANY}/refresh`, ({ request }) => withoutKey(request) ?? HttpResponse.json({ jobId: MOCK_REFRESH_JOB_ID }, { status: 202 })),
];
