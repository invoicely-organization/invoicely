// @vitest-environment jsdom
// INV-86 "Сроковете и задачите на всяка фирма": the screens „Задачи“ and „Срокове“, „Провери сега“ and „Има служители“
// (К6, К7, К8, К11–К14, К17–К25 on the web). The whole app (App) is rendered in jsdom, with the api answered by MSW: the
// mocks of the contract (services/mocks/tasks.mocks.ts, the example of the task: today 30.11.2026, start 01.09.2026,
// a VAT registration and employees) and the company and the job of a refresh of this test. The same criteria against the
// real api are the E2E tests of INV-86 (e2e/scenarios, S-11, S-12, S-06 step 5).
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { toast as sonnerToast } from 'sonner';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { CompanyState, DeadlineList, Job, TaskList } from '@invoicely/shared';
import {
  MOCK_COMPANY_STATE,
  MOCK_DEADLINE_LIST,
  MOCK_REFRESH_JOB_ID,
  MOCK_TASK_LIST,
  tasksHandlers,
} from '../../services/mocks/tasks.mocks';

vi.mock('../../helpers/auth/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../helpers/auth/auth')>();
  return { ...actual, hasSession: async () => true, accessToken: async () => null, sessionEmail: async () => 'maria@kantora-a.test' };
});

// "днес е 30.11.2026" (10:00 in Sofia); only Date is replaced, the timers of the polling run.
const NOW = new Date('2026-11-30T08:00:00.000Z');

// An address nobody really reaches: MSW answers it.
const API_URL = 'https://api-probe86.invoicely-test.example.bg';
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e86';
const WORKSPACE_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e02';
const ME = {
  id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e01',
  email: 'maria@kantora-a.test',
  fullName: 'Мария Тестова',
  workspaces: [{ id: WORKSPACE_ID, name: 'Кантора А', role: 'workspace_owner' }],
};
const COMPANY = {
  id: COMPANY_ID,
  workspaceId: WORKSPACE_ID,
  eik: '203456783',
  name: 'Фирма А ЕООД',
  vatNumber: 'BG203456783',
  vatRegisteredFrom: '2024-03-01',
  street: 'ул. „Тестова“',
  streetNo: '1',
  city: 'София',
  postalCode: '1000',
  region: 'София-град',
  country: 'BG',
  phone: '+359 2 000 0000',
  email: 'office@firma-a.test',
  startDate: '2026-09-01',
  registeredOn: null,
  startDateLocked: false,
  hasEmployees: true,
  version: 1,
  role: 'accountant',
  updatedAt: '2026-11-30T08:00:00Z',
  updatedBy: { id: ME.id, fullName: ME.fullName },
};

// Texts of the task, exactly as written there.
const T = {
  tasks: 'Задачи', // К19, К20
  deadlines: 'Срокове', // К19, К20
  reminders: 'Напомняния', // К7, К19
  dashboard: 'Табло', // К20
  firm: 'Фирма А ЕООД', // К20
  refresh: 'Провери сега', // К11
  lastCheck: 'Последна проверка: 30.11.2026, 14:05', // К11
  open: 'Отвори', // К17
  allGood: 'Всичко е наред', // К18
  toDashboard: 'Към таблото', // К18
  overdue: 'изтекъл', // К22
  soon: 'до 3 дни', // К22
  reminder: 'напомняне', // К7, К22
  finding: 'находка', // К23
  noDeadlines: 'Тази фирма няма законови срокове. Те идват от ДДС регистрацията и от „Има служители“ в „Данни на фирмата“.', // К24
  toCompanyData: 'Към данните на фирмата', // К24
  checked: 'Проверката мина', // К25
  failed: 'Проверката не мина', // К13 (the message of the job)
  retry: 'Опитай пак', // К13
  noAccess: 'Нямаш достъп до тази фирма', // К14
  hasEmployees: 'Има служители', // К6
  save: 'Запиши',
};

const WAIT = { timeout: 10_000 };
const COMPANY_URL = `${API_URL}/api/v1/companies/:companyId`;
const JOB_URL = `${COMPANY_URL}/jobs/:jobId`;

// What the test answers and what the app sent.
const state = {
  company: COMPANY as Record<string, unknown>,
  patches: [] as Record<string, unknown>[],
  posts: [] as Record<string, unknown>[],
  refreshKeys: [] as string[],
  deadlineReads: 0,
  // The statuses of the refresh job, one per read of GET /jobs/{jobId}; the last one stays.
  jobStatuses: ['running', 'succeeded'] as Job['status'][],
  jobReads: 0,
};

function job(status: Job['status']): Job {
  return {
    jobId: MOCK_REFRESH_JOB_ID,
    status,
    progress: null,
    result: status === 'succeeded' ? { refreshedAt: '2026-11-30T12:10:00Z' } : null,
    error: status === 'failed' ? { code: 'REFRESH_FAILED', message: T.failed } : null,
  };
}

const server = setupServer(
  http.get(`${API_URL}/api/v1/me`, () => HttpResponse.json(ME)),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/dashboard`, () =>
    HttpResponse.json({ companies: { items: [{ companyId: COMPANY_ID, companyName: COMPANY.name, eik: COMPANY.eik, role: 'accountant' }], nextCursor: null } }),
  ),
  http.get(`${API_URL}/api/v1/companies/:companyId/findings`, () => HttpResponse.json({ items: [], nextCursor: null })),
  http.get(COMPANY_URL, () => HttpResponse.json(state.company)),
  http.patch(COMPANY_URL, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    state.patches.push(body);
    state.company = { ...state.company, ...body, version: 2 };
    return HttpResponse.json(state.company);
  }),
  http.get(`${COMPANY_URL}/deadlines`, () => {
    state.deadlineReads += 1;
    return HttpResponse.json(MOCK_DEADLINE_LIST);
  }),
  http.post(`${COMPANY_URL}/refresh`, ({ request }) => {
    state.refreshKeys.push(request.headers.get('Idempotency-Key') ?? '');
    return HttpResponse.json({ jobId: MOCK_REFRESH_JOB_ID }, { status: 202 });
  }),
  http.get(JOB_URL, () => {
    const status = state.jobStatuses[Math.min(state.jobReads, state.jobStatuses.length - 1)] ?? 'queued';
    state.jobReads += 1;
    return HttpResponse.json(job(status));
  }),
  ...tasksHandlers,
);

function forbidden() {
  return HttpResponse.json({ error: { code: 'FORBIDDEN', message: T.noAccess } }, { status: 403 });
}

beforeAll(() => {
  vi.stubEnv('VITE_API_URL', API_URL);
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  server.listen();
});

afterAll(() => {
  server.close();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  state.company = COMPANY;
  state.patches = [];
  state.posts = [];
  state.refreshKeys = [];
  state.deadlineReads = 0;
  state.jobStatuses = ['running', 'succeeded'];
  state.jobReads = 0;
});

afterEach(() => {
  server.resetHandlers();
  cleanup();
  sonnerToast.dismiss(); // sonner keeps its toasts outside the app: the next test must not see this one's message
});

const tasksPath = `/c/${COMPANY_ID}/tasks`;
const deadlinesPath = `/c/${COMPANY_ID}/deadlines`;

// A fresh app at an address: new modules (router, cache).
async function open(path: string): Promise<void> {
  cleanup();
  window.history.replaceState(null, '', path);
  vi.resetModules();
  const { App } = await import('../../app/app');
  const app: ReactElement = <App />;
  render(app);
}

async function openTasks(): Promise<void> {
  await open(tasksPath);
  await screen.findByRole('heading', { level: 1, name: T.tasks }, WAIT);
}

async function openDeadlines(): Promise<void> {
  await open(deadlinesPath);
  await screen.findByRole('heading', { level: 1, name: T.deadlines }, WAIT);
}

// The row of a deadline or a task (ListRow, data-slot="list-row") with the exact text `title` that holds every one of
// `texts`.
function rowWith(title: string, ...texts: string[]): HTMLElement {
  for (const el of screen.getAllByText(title, { exact: true })) {
    const row = el.closest<HTMLElement>('[data-slot="list-row"]');
    if (row !== null && texts.every((t) => row.textContent?.includes(t) === true)) return row;
  }
  throw new Error(`no row "${title}" with ${texts.join(', ')}`);
}

// The chip of a row: the element with exactly this text.
function chipIn(row: HTMLElement, text: string): HTMLElement {
  return within(row).getByText(text, { exact: true });
}

// The orange buttons of the screen: the main action has the colour of the token `primary` (components/button `default`).
function orangeButtons(): string[] {
  return [...document.querySelectorAll<HTMLElement>('main button, main a[data-slot="button"]')]
    .filter((el) => el.className.split(/\s+/).includes('bg-primary'))
    .map((el) => el.textContent ?? '');
}

function refreshButton(): HTMLButtonElement {
  const el = screen.getByRole('button', { name: T.refresh });
  if (!(el instanceof HTMLButtonElement)) throw new Error('„Провери сега“ is not a button');
  return el;
}

// In the screen: the menu of the company in the top part has links „Табло“ and „Задачи“ too (INV-109 К10).
function hrefOf(name: string): string | null {
  return within(screen.getByRole('main')).getByRole('link', { name }).getAttribute('href');
}

describe('„Задачи“', { timeout: 30_000 }, () => {
  test('К19, К20: /c/{companyId}/tasks is the page „Задачи“: the link back „Табло“ to /, the title „Задачи“ and under it the muted „Фирма А ЕООД“', async () => {
    await openTasks();
    expect(hrefOf(T.dashboard)).toBe('/'); // К20
    // In the screen: the top bar shows the name of the firm too, in the switcher (INV-90 К1).
    expect(await within(screen.getByRole('main')).findByText(T.firm, { exact: true }, WAIT)).toBeTruthy(); // К20: "под него приглушено „Фирма А ЕООД“"
    expect(within(screen.getByRole('main')).getByText(T.firm, { exact: true }).className).toContain('text-muted-foreground');
    expect(screen.queryByRole('dialog')).toBeNull(); // К21: "страници; диалози няма"
  });

  test('К11: top right of the header: „Провери сега“ and next to it the muted „Последна проверка: 30.11.2026, 14:05“', async () => {
    await openTasks();
    await waitFor(() => screen.getByText(T.lastCheck), WAIT); // К11
    expect(screen.getByText(T.lastCheck).className).toContain('text-muted-foreground'); // К11: "приглушено"
    const header = refreshButton().closest('[data-slot="page-header"]');
    expect(header).not.toBeNull(); // К11: "горе вдясно в заглавната част"
    expect(header?.textContent).toContain(T.lastCheck);
  });

  test('К17, К21: on top one next step — the first task „ДДС за 09.2026, изтекъл преди 47 дни“ — with the one orange button „Отвори“ to „Срокове“', async () => {
    await openTasks();
    await waitFor(() => screen.getByText('ДДС за 09.2026, изтекъл преди 47 дни'), WAIT); // К17
    expect(hrefOf(T.open)).toBe(deadlinesPath); // К17: "за срок бутонът води към „Срокове“"
    expect(orangeButtons()).toEqual([T.open]); // К17, К21: "главен бутон е само този"
    expect(refreshButton().className).toContain('inset-shadow-line'); // К21: "„Провери сега“ ... бели с контур"
    expect(refreshButton().className).not.toContain('bg-primary');
  });

  test('К17: when the first task is the finding „Липсват данни за фактура“, „Отвори“ goes to the card of the company', async () => {
    const finding = MOCK_TASK_LIST.items.find((t) => t.kind === 'finding');
    if (finding === undefined) throw new Error('the mock has no finding task');
    const onlyFinding: TaskList = { items: [finding], nextCursor: null };
    server.use(http.get(`${COMPANY_URL}/tasks`, () => HttpResponse.json(onlyFinding)));
    await openTasks();
    await waitFor(() => screen.getByText('Липсват данни за фактура: град, пощенски код'), WAIT);
    expect(hrefOf(T.open)).toBe(`/c/${COMPANY_ID}`); // К17
    expect(orangeButtons()).toEqual([T.open]);
  });

  test('К8, К23: under the next step every other task is a grey row with an arrow, the whole row a link; overdue deadlines say so with the chip „изтекъл“; the finding is last with „находка“ and no chip', async () => {
    await openTasks();
    await waitFor(() => screen.getByText('обр. 1 и обр. 6 за 09.2026'), WAIT);
    const forms = rowWith('обр. 1 и обр. 6 за 09.2026', 'до 26.10.2026 · изтекъл преди 35 дни'); // К23
    expect(chipIn(forms, T.overdue).className).toContain('text-destructive'); // К8, К23: "в червено, винаги с текста за срока"
    const formsLink = forms.closest('a') ?? forms.querySelector('a');
    expect(formsLink?.getAttribute('href')).toBe(deadlinesPath); // К23: "Клик на реда води там, където води „Отвори“"
    expect(formsLink?.querySelector('svg')).not.toBeNull(); // К23: "със стрелка вдясно"

    const later = rowWith('ДДС за 11.2026', 'до 14.12.2026 · срок след 14 дни');
    expect(within(later).queryByText(T.overdue, { exact: true })).toBeNull(); // a deadline further ahead has no chip
    expect(within(later).queryByText(T.soon, { exact: true })).toBeNull();

    const finding = rowWith('Липсват данни за фактура: град, пощенски код', T.finding); // К23
    expect(within(finding).queryByText(T.overdue, { exact: true })).toBeNull(); // К23: "без чип"
    const findingLink = finding.closest('a') ?? finding.querySelector('a');
    expect(findingLink?.getAttribute('href')).toBe(`/c/${COMPANY_ID}`); // К23 = К17 for a finding

    // К8: the deadlines by date, the earliest first, the task of the finding at the end.
    const text = document.querySelector('main')?.textContent ?? '';
    const order = ['ДДС за 09.2026', 'обр. 1 и обр. 6 за 09.2026', 'ДДС за 10.2026', 'обр. 1 и обр. 6 за 01.2027', 'Липсват данни за фактура'];
    const at = order.map((t) => text.indexOf(t));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // The first task is the next step, not a row again.
    expect(screen.getAllByText(/ДДС за 09\.2026/)).toHaveLength(1);
  });

  test('К7: the reminders are not in „Задачи“', async () => {
    await openTasks();
    await waitFor(() => screen.getByText('обр. 1 и обр. 6 за 09.2026'), WAIT);
    expect(screen.queryByText(T.reminder, { exact: true })).toBeNull(); // К7
    expect(screen.queryByText(/ГДД|ГФО|Приложение 9/)).toBeNull();
  });

  test('К18: without tasks on top is „Всичко е наред“ and the orange „Към таблото“ to /', async () => {
    server.use(http.get(`${COMPANY_URL}/tasks`, () => HttpResponse.json({ items: [], nextCursor: null })));
    await openTasks();
    await waitFor(() => screen.getByText(T.allGood), WAIT); // К18
    expect(hrefOf(T.toDashboard)).toBe('/'); // К18
    expect(orangeButtons()).toEqual([T.toDashboard]); // К18, К21
    expect(screen.queryByRole('link', { name: T.open })).toBeNull();
  });

  test('К14: without an access to the company only „Нямаш достъп до тази фирма“ is shown', async () => {
    server.use(
      http.get(COMPANY_URL, forbidden),
      http.get(`${COMPANY_URL}/tasks`, forbidden),
      http.get(`${COMPANY_URL}/state`, forbidden),
    );
    await open(tasksPath);
    await waitFor(() => screen.getByText(T.noAccess), WAIT); // К14
    expect(within(screen.getByRole('main')).queryByText(T.firm)).toBeNull(); // the screen; the mock of the dashboard still lists the firm
    expect(screen.queryByText(/ДДС за/)).toBeNull();
    expect(screen.queryByRole('button', { name: T.refresh })).toBeNull();
  });
});

describe('„Срокове“', { timeout: 30_000 }, () => {
  test('К19, К20: /c/{companyId}/deadlines is the page „Срокове“: the link back „Задачи“ to the tasks, the title „Срокове“ and under it „Фирма А ЕООД“', async () => {
    await openDeadlines();
    expect(hrefOf(T.tasks)).toBe(tasksPath); // К20
    expect(await within(screen.getByRole('main')).findByText(T.firm, { exact: true }, WAIT)).toBeTruthy(); // К20 (the switcher of the top bar shows it too, INV-90 К1)
    expect(screen.queryByRole('dialog')).toBeNull(); // К21
  });

  test('К11: „Провери сега“ and „Последна проверка: 30.11.2026, 14:05“ are top right on „Срокове“ too', async () => {
    await openDeadlines();
    await waitFor(() => screen.getByText(T.lastCheck), WAIT); // К11
    expect(refreshButton().closest('[data-slot="page-header"]')?.textContent).toContain(T.lastCheck);
  });

  test('К22: the deadlines in groups by the month of the due date („Октомври 2026“ …), each a grey row without a click: the title, the muted „до … · …“ and the chip', async () => {
    await openDeadlines();
    await waitFor(() => screen.getByText('ДДС за 09.2026'), WAIT);
    for (const label of ['Октомври 2026', 'Ноември 2026', 'Декември 2026', 'Януари 2027', 'Февруари 2027']) {
      expect(screen.getByText(label, { exact: true })).toBeTruthy(); // К22: "малък надпис над групата"
    }
    expect(screen.queryByText('Септември 2026', { exact: true })).toBeNull(); // the month of the due date, not of the period

    const vat09 = rowWith('ДДС за 09.2026', 'до 14.10.2026 · изтекъл преди 47 дни'); // К1, К22
    expect(chipIn(vat09, T.overdue).className).toContain('text-destructive'); // К22: "„изтекъл“ (червен)"
    expect(vat09.closest('a')).toBeNull(); // К22: "сив ред" without a click
    expect(within(vat09).queryAllByRole('button')).toEqual([]);

    rowWith('обр. 1 и обр. 6 за 09.2026', 'до 26.10.2026 · изтекъл преди 35 дни'); // К1, К2
    rowWith('ДДС за 10.2026', 'до 16.11.2026 · изтекъл преди 14 дни'); // К2, К3
    const vat11 = rowWith('ДДС за 11.2026', 'до 14.12.2026 · срок след 14 дни'); // К22
    expect(within(vat11).queryByText(T.overdue, { exact: true })).toBeNull(); // К22: "Срок по-напред е без чип"
    expect(within(vat11).queryByText(T.soon, { exact: true })).toBeNull();
    rowWith('ДДС за 01.2027', 'до 15.02.2027 · срок след 77 дни'); // К4
    expect(screen.queryByText('ДДС за 02.2027')).toBeNull(); // К4

    // К22: "Октомври 2026" is above the deadlines due in October.
    const text = document.querySelector('main')?.textContent ?? '';
    expect(text.indexOf('Октомври 2026')).toBeLessThan(text.indexOf('ДДС за 09.2026'));
    expect(text.indexOf('ДДС за 09.2026')).toBeLessThan(text.indexOf('Ноември 2026'));
  });

  test('К3, К22: a deadline today or in up to 3 days has the red chip „до 3 дни“; the days come from the server: „срок след 2 дни“, „днес“, „утре“', async () => {
    const soon: DeadlineList = {
      ...MOCK_DEADLINE_LIST,
      items: [
        { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d7001', ruleCode: 'vat_return', period: '2026-11', dueDate: '2026-12-14', daysLeft: 2, urgency: 'due_soon' },
        { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d7002', ruleCode: 'nra_forms_1_6', period: '2026-10', dueDate: '2026-11-25', daysLeft: 0, urgency: 'due_soon' },
        { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d7003', ruleCode: 'vat_return', period: '2026-10', dueDate: '2026-11-16', daysLeft: 1, urgency: 'due_soon' },
        { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d7004', ruleCode: 'nra_forms_1_6', period: '2026-09', dueDate: '2026-10-26', daysLeft: -1, urgency: 'overdue' },
      ],
    };
    server.use(http.get(`${COMPANY_URL}/deadlines`, () => HttpResponse.json(soon)));
    await openDeadlines();
    await waitFor(() => screen.getByText('ДДС за 11.2026'), WAIT);
    const in2 = rowWith('ДДС за 11.2026', 'до 14.12.2026 · срок след 2 дни'); // К3
    expect(chipIn(in2, T.soon).className).toContain('text-destructive'); // К22: "„до 3 дни“ (червен)"
    chipIn(rowWith('обр. 1 и обр. 6 за 10.2026', 'до 25.11.2026 · днес'), T.soon); // К22: "срок днес"
    chipIn(rowWith('ДДС за 10.2026', 'до 16.11.2026 · утре'), T.soon);
    chipIn(rowWith('обр. 1 и обр. 6 за 09.2026', 'до 26.10.2026 · изтекъл преди 1 ден'), T.overdue);
  });

  test('К7, К19, К22: under the deadlines the group „Напомняния“, each row with the grey chip „напомняне“: ГДД, ГФО, the advance payment by ЗКПО and Приложение 9', async () => {
    await openDeadlines();
    await waitFor(() => screen.getByText(T.reminders, { exact: true }), WAIT); // К19: "с надпис „Напомняния“"
    const gdd = rowWith('ГДД за 2026', 'до 30.06.2027'); // К7, К22
    expect(chipIn(gdd, T.reminder).className).toContain('bg-chip'); // К22: "чип „напомняне“ (сив)"
    chipIn(rowWith('ГФО за 2026', 'до 30.09.2027'), T.reminder); // К7
    chipIn(rowWith('Авансова вноска по ЗКПО за I тримесечие на 2027', 'до 15.04.2027'), T.reminder); // К7
    chipIn(rowWith('Приложение 9 към НОИ', 'до 10-о число на месеца след представен болничен'), T.reminder); // К7
    expect(screen.getAllByText(T.reminder, { exact: true })).toHaveLength(4);
    // К19: the group is second, under the deadlines, on the same screen; it has no address and no link of its own.
    const text = document.querySelector('main')?.textContent ?? '';
    expect(text.indexOf('ДДС за 01.2027')).toBeLessThan(text.indexOf(T.reminders));
    expect(screen.queryByRole('link', { name: T.reminders })).toBeNull();
    expect(orangeButtons()).toEqual([]); // К21: "Срокове": no orange button outside the empty state
  });

  test('К7: without employees Приложение 9 is not among the reminders', async () => {
    server.use(
      http.get(`${COMPANY_URL}/deadlines`, () =>
        HttpResponse.json({ ...MOCK_DEADLINE_LIST, reminders: MOCK_DEADLINE_LIST.reminders.filter((r) => r.ruleCode !== 'nssi_appendix_9') }),
      ),
    );
    await openDeadlines();
    await waitFor(() => screen.getByText('ГДД за 2026'), WAIT);
    expect(screen.queryByText('Приложение 9 към НОИ')).toBeNull(); // К7
  });

  test('К24: without a legal deadline the muted text and the orange „Към данните на фирмата“ to the card; „Напомняния“ stays under it', async () => {
    const none: DeadlineList = {
      items: [],
      nextCursor: null,
      reminders: MOCK_DEADLINE_LIST.reminders.filter((r) => r.ruleCode !== 'nssi_appendix_9'),
    };
    server.use(http.get(`${COMPANY_URL}/deadlines`, () => HttpResponse.json(none)));
    await openDeadlines();
    await waitFor(() => screen.getByText(T.noDeadlines), WAIT); // К24
    expect(screen.getByText(T.noDeadlines).className).toContain('text-muted-foreground'); // К24: "приглушено"
    expect(hrefOf(T.toCompanyData)).toBe(`/c/${COMPANY_ID}`); // К24
    expect(orangeButtons()).toEqual([T.toCompanyData]); // К21, К24
    const text = document.querySelector('main')?.textContent ?? '';
    expect(text.indexOf(T.toCompanyData)).toBeLessThan(text.indexOf(T.reminders)); // К24: "„Напомняния“ остава под него"
    rowWith('ГДД за 2026', 'до 30.06.2027');
  });

  test('К14: without an access to the company only „Нямаш достъп до тази фирма“ is shown', async () => {
    server.use(
      http.get(COMPANY_URL, forbidden),
      http.get(`${COMPANY_URL}/deadlines`, forbidden),
      http.get(`${COMPANY_URL}/state`, forbidden),
    );
    await open(deadlinesPath);
    await waitFor(() => screen.getByText(T.noAccess), WAIT); // К14
    expect(within(screen.getByRole('main')).queryByText(T.firm)).toBeNull(); // the screen; the mock of the dashboard still lists the firm
    expect(screen.queryByText(/ДДС за|ГДД/)).toBeNull();
    expect(screen.queryByRole('button', { name: T.refresh })).toBeNull();
  });
});

describe('„Провери сега“', { timeout: 40_000 }, () => {
  test('К11, К25: the check runs; then the toast „Проверката мина“, the same screen, the list read again and the new time of „Последна проверка“', async () => {
    let refreshed = false;
    const after: DeadlineList = { ...MOCK_DEADLINE_LIST, items: MOCK_DEADLINE_LIST.items.filter((d) => d.ruleCode !== 'nra_forms_1_6') };
    const stateNow = (): CompanyState => (refreshed ? { refreshedAt: '2026-11-30T12:10:00Z', refreshJobId: null } : MOCK_COMPANY_STATE);
    server.use(
      http.get(`${COMPANY_URL}/state`, () => HttpResponse.json(stateNow())),
      http.get(`${COMPANY_URL}/deadlines`, () => {
        state.deadlineReads += 1;
        return HttpResponse.json(refreshed ? after : MOCK_DEADLINE_LIST);
      }),
      http.get(JOB_URL, () => {
        state.jobReads += 1;
        if (state.jobReads >= 2) refreshed = true;
        return HttpResponse.json(job(state.jobReads >= 2 ? 'succeeded' : 'running'));
      }),
    );
    await openDeadlines();
    await waitFor(() => screen.getByText('обр. 1 и обр. 6 за 09.2026'), WAIT);
    await waitFor(() => screen.getByText(T.lastCheck), WAIT);
    fireEvent.click(refreshButton());

    expect(await screen.findByText(T.checked, undefined, WAIT)).toBeTruthy(); // К25: "тост „Проверката мина“"
    expect(window.location.pathname).toBe(deadlinesPath); // К25: "оставам на същия екран"
    await waitFor(() => expect(screen.queryByText('обр. 1 и обр. 6 за 09.2026')).toBeNull(), WAIT); // К11, К25: "списъкът е опреснен"
    await waitFor(() => screen.getByText('Последна проверка: 30.11.2026, 14:10'), WAIT); // К11: "часът се сменя"
    expect(state.refreshKeys).toHaveLength(1);
    expect(state.refreshKeys[0]).toMatch(/^[0-9a-f-]{36}$/); // ADR-001 §11: Idempotency-Key
  });

  test('К12: while the check runs the button is not active and a second press starts nothing', async () => {
    state.jobStatuses = ['running'];
    await openDeadlines();
    await waitFor(() => screen.getByText(T.lastCheck), WAIT);
    fireEvent.click(refreshButton());
    await waitFor(() => expect(refreshButton().disabled).toBe(true), WAIT); // К12: "бутонът е неактивен до края"
    await waitFor(() => expect(state.jobReads).toBeGreaterThan(0), WAIT);
    fireEvent.click(refreshButton());
    expect(state.refreshKeys).toHaveLength(1); // К12: "нова не тръгва"
  });

  test('К12: when a refresh of the company is already running (state.refreshJobId), the button is not active from the start', async () => {
    server.use(http.get(`${COMPANY_URL}/state`, () => HttpResponse.json({ ...MOCK_COMPANY_STATE, refreshJobId: MOCK_REFRESH_JOB_ID })));
    state.jobStatuses = ['running'];
    await openTasks();
    await waitFor(() => screen.getByText(T.lastCheck), WAIT);
    await waitFor(() => expect(refreshButton().disabled).toBe(true), WAIT); // К12
  });

  test('К13: when the refresh fails on its last attempt the screen shows the error and „Опитай пак“; „Последна проверка“ does not change; „Опитай пак“ is a new intent with a new key', async () => {
    state.jobStatuses = ['running', 'failed'];
    await openTasks();
    await waitFor(() => screen.getByText(T.lastCheck), WAIT);
    fireEvent.click(refreshButton());
    expect(await screen.findByText(T.failed, undefined, WAIT)).toBeTruthy(); // К13: "съобщението за грешка"
    const retry = screen.getByRole('button', { name: T.retry }); // К13
    expect(retry.className).toContain('inset-shadow-line'); // К21: "„Опитай пак“ ... бял с контур"
    expect(screen.getByText(T.lastCheck)).toBeTruthy(); // К13: "„Последна проверка“ не се сменя"
    expect(screen.queryByText(T.checked)).toBeNull();
    expect(orangeButtons()).toEqual([T.open]); // К21

    state.jobStatuses = ['succeeded'];
    state.jobReads = 0;
    fireEvent.click(retry);
    await waitFor(() => expect(state.refreshKeys).toHaveLength(2), WAIT);
    expect(state.refreshKeys[1]).not.toBe(state.refreshKeys[0]); // ADR-001 §11: "ново намерение с нов ключ"
  });
});

describe('„Има служители“', { timeout: 30_000 }, () => {
  function checkbox(): HTMLInputElement {
    const el = screen.getByRole('checkbox', { name: T.hasEmployees });
    if (!(el instanceof HTMLInputElement)) throw new Error('„Има служители“ is not a checkbox');
    return el;
  }

  test('К6: „Има служители“ is on when I add a company and goes with the POST as hasEmployees', async () => {
    server.use(
      http.get(`${API_URL}/api/v1/registry/eik/:eik`, ({ params }) =>
        HttpResponse.json({ eik: String(params['eik']), valid: true, vatNumber: null, vies: { status: 'not_found' } }),
      ),
      http.post(`${API_URL}/api/v1/workspaces/:workspaceId/companies`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        state.posts.push(body);
        return HttpResponse.json({ ...COMPANY, ...body }, { status: 201 });
      }),
    );
    await open('/companies/new');
    fireEvent.change(await screen.findByRole('textbox', { name: 'ЕИК' }, WAIT), { target: { value: '203456783' } });
    fireEvent.click(screen.getByRole('button', { name: 'Намери' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Име' }, WAIT), { target: { value: 'Фирма А ЕООД' } });
    expect(checkbox().checked).toBe(true); // К6: "Когато създам фирма, тогава „Има служители“ е включено"
    fireEvent.click(screen.getByRole('button', { name: T.save }));
    await waitFor(() => expect(state.posts).toHaveLength(1), WAIT);
    expect(state.posts[0]?.['hasEmployees']).toBe(true); // К6
  });

  test('К6: on „Данни на фирмата“ „Има служители“ shows the company and, switched off and saved, goes with the PATCH', async () => {
    await open(`/c/${COMPANY_ID}`);
    await waitFor(() => checkbox(), WAIT);
    expect(checkbox().checked).toBe(true);
    fireEvent.click(checkbox());
    expect(checkbox().checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: T.save }));
    await waitFor(() => expect(state.patches).toEqual([{ hasEmployees: false, version: 1 }]), WAIT); // К6: "изключа и запиша"
    await waitFor(() => expect(checkbox().checked).toBe(false), WAIT);
  });

  test('К19: the sections of the card lead to „Задачи“ and „Срокове“ at their own addresses', async () => {
    await open(`/c/${COMPANY_ID}`);
    await waitFor(() => within(screen.getByRole('main')).getByRole('link', { name: T.tasks }), WAIT);
    expect(hrefOf(T.tasks)).toBe(tasksPath); // К19
    expect(hrefOf(T.deadlines)).toBe(deadlinesPath); // К19
  });
});
