// @vitest-environment jsdom
// INV-88 "Таблото „Всички фирми“ и блокът „Днес“" on the web: the screen of "/" (К1, К7, К8, К10, К12, К14, К17–К26).
// The whole app (App) is rendered in jsdom, with the api answered by MSW: the mock of the contract
// (services/mocks/dashboard.mocks.ts, the seed „Кантора Табло“ on 30.11.2026) and the answers of each test. The same
// criteria against the real api, the background jobs and the browser are e2e/scenarios/inv88-tablo.spec.ts, S-13 and
// S-14; the state and the order of the companies are counted by the server (packages/domain/src/tasks).
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Dashboard, DashboardCompany, UpcomingDeadline } from '@invoicely/shared';
import {
  MOCK_DASHBOARD,
  MOCK_DASHBOARD_GREEN,
  MOCK_DASHBOARD_IDS,
  MOCK_DASHBOARD_RED,
  MOCK_DASHBOARD_YELLOW,
} from '../../services/mocks/dashboard.mocks';
import { MOCK_COMPANY_STATE, MOCK_DEADLINE_LIST, MOCK_TASK_LIST } from '../../services/mocks/tasks.mocks';

vi.mock('../../helpers/auth/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../helpers/auth/auth')>();
  return { ...actual, hasSession: async () => true, accessToken: async () => null, sessionEmail: async () => 'maria@kantora-tablo.test' };
});

// "В тестовете днес е 30.11.2026" (10:00 in Sofia); only Date is replaced, the timers of the search and the polling run.
const NOW = new Date('2026-11-30T08:00:00.000Z');

// An address nobody really reaches: MSW answers it.
const API_URL = 'https://api-probe88.invoicely-test.example.bg';
const WORKSPACE_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0802';
const ME = {
  id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0801',
  email: 'maria@kantora-tablo.test',
  fullName: 'Мария Тестова',
  workspaces: [{ id: WORKSPACE_ID, name: 'Кантора Табло', role: 'workspace_owner' }],
};

// Texts of the task, exactly as written there.
const T = {
  title: 'Табло', // К18
  subtitle: 'Всички фирми', // К18
  search: 'Търси фирма или ЕИК', // К18
  addCompany: 'Добави фирма', // К18, К23
  red: 'Спешно', // К1, К24
  yellow: 'Има работа', // К1, К24
  green: 'Наред', // К1, К24
  redLine: 'срок до 3 дни или блокираща находка', // К24
  yellowLine: 'находки или срок до 7 дни', // К24
  ofAll: (n: number) => `от ${String(n)} фирми`, // К24
  today: 'Днес', // К7, К25
  seeAll: (n: number) => `Виж всички (${String(n)})`, // К7
  open: 'Отвори', // К8, К17, К23, К26
  week: 'Следващите 7 дни', // К9, К19, К25
  later: 'По-късно', // К19
  noWeek: 'Няма срокове тази седмица.', // К19
  noToday: 'Днес няма спешна работа', // К12
  empty: 'Още нямаш фирми', // К12
  noMatch: 'Няма фирми по търсенето', // К12
  firm: 'Фирма', // К26
  left: 'Какво остава', // К26
  urgent: 'спешно', // К2
  work: 'има работа', // К3
  fine: 'наред', // К4
  vat09: 'ДДС за 09.2026, изтекъл преди 47 дни', // К2
  vat11: 'ДДС за 11.2026, срок след 14 дни', // К4
  reminder: 'напомняне', // К9
  nap: 'НАП', // К25
  noi: 'НОИ', // К25
  toDashboard: 'Към таблото', // INV-211 К5
};

const WAIT = { timeout: 10_000 };
// The first test imports the whole app; on a busy machine that alone can take more than the default 5 s.
vi.setConfig({ testTimeout: 30_000 });
const DASHBOARD_URL = `${API_URL}/api/v1/workspaces/:workspaceId/dashboard`;

// What the test answers and what the app asked.
const state = {
  dashboard: MOCK_DASHBOARD as Dashboard,
  // The answer by the query of the request, when a test gives one (key: the value of `state`, or "q:<text>").
  byQuery: new Map<string, Dashboard>(),
  queries: [] as URLSearchParams[],
};

function answer(search: URLSearchParams): Dashboard {
  const q = search.get('q') ?? '';
  const filter = search.get('state') ?? '';
  return state.byQuery.get(q === '' ? filter : `q:${q}`) ?? state.dashboard;
}

const server = setupServer(
  http.get(`${API_URL}/api/v1/me`, () => HttpResponse.json(ME)),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/transfers`, () => HttpResponse.json({ items: [], nextCursor: null })),
  http.get(DASHBOARD_URL, ({ request }) => {
    const search = new URL(request.url).searchParams;
    state.queries.push(search);
    return HttpResponse.json(answer(search));
  }),
  http.get(`${API_URL}/api/v1/companies/:companyId`, ({ params }) =>
    HttpResponse.json({
      id: params['companyId'],
      workspaceId: WORKSPACE_ID,
      eik: '999000113',
      name: 'Фирма Червена ЕООД',
      vatNumber: null,
      vatRegisteredFrom: null,
      street: null,
      streetNo: null,
      city: null,
      postalCode: null,
      region: null,
      country: 'BG',
      phone: null,
      email: null,
      startDate: '2026-09-01',
      registeredOn: null,
      startDateLocked: false,
      hasEmployees: true,
      version: 1,
      role: 'accountant',
      updatedAt: '2026-11-30T08:00:00Z',
      updatedBy: { id: ME.id, fullName: ME.fullName },
    }),
  ),
  http.get(`${API_URL}/api/v1/companies/:companyId/findings`, () => HttpResponse.json({ items: [], nextCursor: null })),
  http.get(`${API_URL}/api/v1/companies/:companyId/deadlines`, () => HttpResponse.json(MOCK_DEADLINE_LIST)),
  http.get(`${API_URL}/api/v1/companies/:companyId/tasks`, () => HttpResponse.json(MOCK_TASK_LIST)),
  http.get(`${API_URL}/api/v1/companies/:companyId/state`, () => HttpResponse.json(MOCK_COMPANY_STATE)),
);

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
  state.dashboard = MOCK_DASHBOARD;
  state.byQuery = new Map();
  state.queries = [];
});

afterEach(() => {
  server.resetHandlers();
  cleanup();
});

// A fresh app at "/": new modules (router, cache).
async function openDashboard(): Promise<void> {
  cleanup();
  window.history.replaceState(null, '', '/');
  vi.resetModules();
  const { App } = await import('../../app/app');
  const app: ReactElement = <App />;
  render(app);
  await screen.findByRole('heading', { level: 1, name: T.title }, WAIT);
  // The data has come: the tiles are drawn.
  await screen.findByRole('region', { name: 'Състояние на фирмите' }, WAIT);
}

const ID = (n: number) => `0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d1${String(n).padStart(3, '0')}`;
const LETTERS = 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЮЯ';

// A made-up company of the dashboard: „Фирма А ЕООД“, „Фирма Б ЕООД“, ...
function company(n: number, over: Partial<DashboardCompany> = {}): DashboardCompany {
  return {
    ...MOCK_DASHBOARD_RED,
    companyId: ID(n),
    companyName: `Фирма ${LETTERS[n] ?? String(n)} ЕООД`,
    eik: `9990${String(n).padStart(5, '0')}`,
    ...over,
  };
}

function upcoming(over: Partial<UpcomingDeadline>): UpcomingDeadline {
  return {
    ruleCode: 'vat_return',
    reminder: false,
    period: '2026-11',
    dueDate: '2026-12-14',
    daysLeft: 14,
    movedFrom: null,
    movedBecause: null,
    companyCount: 1,
    companies: [{ companyId: MOCK_DASHBOARD_IDS.green, companyName: MOCK_DASHBOARD_GREEN.companyName }],
    ...over,
  };
}

function region(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

function table(): HTMLElement {
  return screen.getByRole('table', { name: T.subtitle });
}

// The row of the table that holds the name.
function tableRow(name: string): HTMLElement {
  const row = within(table()).getByText(name, { exact: true }).closest('tr');
  if (row === null) throw new Error(`no row of ${name}`);
  return row;
}

// The row (ListRow, data-slot="list-row") of a region with the exact text `title`.
function listRow(where: HTMLElement, title: string): HTMLElement {
  const row = within(where).getByText(title, { exact: true }).closest<HTMLElement>('[data-slot="list-row"]');
  if (row === null) throw new Error(`no row "${title}"`);
  return row;
}

function tile(label: string): HTMLElement {
  return screen.getByRole('button', { name: new RegExp(`^${label}`) });
}

const lastQuery = () => state.queries.at(-1);

describe('К18, К23: the top of the screen', () => {
  test('К18: the title „Табло“, under it „Всички фирми“, on the right the search „Търси фирма или ЕИК“ and „Добави фирма“, which opens the adding of a company', async () => {
    await openDashboard();
    const h1 = screen.getByRole('heading', { level: 1, name: T.title });
    expect(h1.parentElement?.textContent).toContain(T.subtitle);
    const header = h1.closest<HTMLElement>('[data-slot="page-header"]');
    expect(header).not.toBeNull();
    const search = within(header ?? document.body).getByRole('searchbox', { name: T.search });
    const add = within(header ?? document.body).getByRole('link', { name: T.addCompany });
    expect(add.getAttribute('href')).toBe('/companies/new');
    // On the right: in the block of the actions, the search first, then the button.
    expect(search.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('К23: „Добави фирма“ is the one orange button; „Отвори“ is a dark button; „Виж всички (N)“ is a link', async () => {
    await openDashboard();
    const orange = [...document.querySelectorAll('a, button')].filter((el) => el.className.split(/\s+/).includes('bg-primary'));
    expect(orange.map((el) => el.textContent)).toEqual([T.addCompany]);
    for (const open of screen.getAllByRole('link', { name: T.open })) expect(open.className).toContain('bg-inverse');
    const seeAll = screen.getByRole('button', { name: T.seeAll(2) });
    expect(seeAll.className).toContain('underline');
    expect(seeAll.className).not.toContain('bg-');
  });
});

describe('К1, К21, К24: the three tiles', () => {
  test('К1, К24: „Спешно 1“, „Има работа 1“, „Наред 1“ in this order, each with its line; „от 3 фирми“ is the number of all the companies', async () => {
    await openDashboard();
    const tiles = within(screen.getByRole('region', { name: 'Състояние на фирмите' })).getAllByRole('button');
    expect(tiles.map((t) => t.textContent)).toEqual([
      `${T.red}1${T.redLine}`,
      `${T.yellow}1${T.yellowLine}`,
      `${T.green}1${T.ofAll(3)}`,
    ]);
    for (const t of tiles) expect(t.getAttribute('data-slot')).toBe('kpi-tile');
  });

  test('К24: „Спешно“ over 0 is the orange tile with white text; at 0 it is white as the others', async () => {
    await openDashboard();
    expect(tile(T.red).className).toContain('bg-hot');
    expect(tile(T.yellow).className).toContain('bg-card');
    cleanup();
    state.dashboard = { ...MOCK_DASHBOARD, counts: { red: 0, yellow: 1, green: 2, total: 3 }, today: [MOCK_DASHBOARD_YELLOW] };
    await openDashboard();
    expect(tile(T.red).className).toContain('bg-card');
    expect(tile(T.red).className).not.toContain('bg-hot');
  });

  test('К1, К21, К24: a click on „Спешно“ filters the list to the red ones and marks the tile; the same tile again removes the filter', async () => {
    state.byQuery.set('red', { ...MOCK_DASHBOARD, companies: { items: [MOCK_DASHBOARD_RED], nextCursor: null } });
    await openDashboard();
    expect(within(table()).getAllByRole('row')).toHaveLength(4); // the head and three companies
    fireEvent.click(tile(T.red));
    await waitFor(() => expect(lastQuery()?.get('state')).toBe('red'), WAIT);
    await waitFor(() => expect(within(table()).queryByText(MOCK_DASHBOARD_GREEN.companyName)).toBeNull(), WAIT);
    expect(within(table()).getByText(MOCK_DASHBOARD_RED.companyName)).toBeTruthy();
    expect(window.location.search).toBe('?state=red'); // ADR-001 §2: the filter is in the address
    expect(tile(T.red).getAttribute('aria-pressed')).toBe('true');
    expect(tile(T.yellow).getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(tile(T.red)); // К21
    await waitFor(() => expect(within(table()).getByText(MOCK_DASHBOARD_GREEN.companyName)).toBeTruthy(), WAIT);
    expect(window.location.search).toBe(''); // the filter is gone from the address too (ADR-001 §2)
    expect(tile(T.red).getAttribute('aria-pressed')).toBe('false');
  });

  test('К1: a click on „Има работа“, then on „Наред“, filters by that state', async () => {
    await openDashboard();
    fireEvent.click(tile(T.yellow));
    await waitFor(() => expect(lastQuery()?.get('state')).toBe('yellow'), WAIT);
    fireEvent.click(tile(T.green));
    await waitFor(() => expect(lastQuery()?.get('state')).toBe('green'), WAIT);
    expect(tile(T.yellow).getAttribute('aria-pressed')).toBe('false');
    expect(tile(T.green).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('К2, К3, К4, К26: the list „Всички фирми“', () => {
  test('К26: a table in a white card with the columns „Фирма“ and „Какво остава“; under the name „ЕИК 999000113“; the state chip and the next action', async () => {
    await openDashboard();
    expect(table().closest('[data-slot="card"]')).not.toBeNull();
    const heads = within(table()).getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads.slice(0, 2)).toEqual([T.firm, T.left]);
    const red = tableRow(MOCK_DASHBOARD_RED.companyName);
    expect(within(red).getByText('ЕИК 999000113')).toBeTruthy();
    expect(within(red).getByText(T.urgent, { exact: true })).toBeTruthy(); // К2
    expect(within(red).getByText(T.vat09, { exact: true })).toBeTruthy(); // К2
    const yellow = tableRow(MOCK_DASHBOARD_YELLOW.companyName);
    expect(within(yellow).getByText(T.work, { exact: true })).toBeTruthy(); // К3
    expect(within(yellow).getByText('1 предупреждение', { exact: true })).toBeTruthy();
    const green = tableRow(MOCK_DASHBOARD_GREEN.companyName);
    expect(within(green).getByText(T.fine, { exact: true })).toBeTruthy(); // К4
    expect(within(green).getByText(T.vat11, { exact: true })).toBeTruthy(); // К4
  });

  test('К26: „Отвори“ at the end of each row is a dark button to „Задачи“ of the company; a click on the row does the same', async () => {
    await openDashboard();
    const red = tableRow(MOCK_DASHBOARD_RED.companyName);
    // One in the last column, one under the next action on a phone (the other is hidden by the width; jsdom has both).
    const opens = within(red).getAllByRole('link', { name: T.open });
    expect(opens.length).toBeGreaterThan(0);
    for (const open of opens) {
      expect(open.getAttribute('href')).toBe(`/c/${MOCK_DASHBOARD_IDS.red}/tasks`);
      expect(open.className).toContain('bg-inverse');
    }
    fireEvent.click(within(tableRow(MOCK_DASHBOARD_GREEN.companyName)).getByText(MOCK_DASHBOARD_GREEN.companyName));
    await waitFor(() => expect(window.location.pathname).toBe(`/c/${MOCK_DASHBOARD_IDS.green}/tasks`), WAIT);
  });

  test('К6: the work behind a deadline is added to its text: „ДДС за 11.2026, срок след 14 дни, 1 блокираща находка“', async () => {
    const blocked = company(1, {
      nextAction: { kind: 'vat_return', period: '2026-11', dueDate: '2026-12-14', daysLeft: 14, blockingFindings: 1, criticalFindings: 0, warningFindings: 0, documentsToReview: 0 },
    });
    state.dashboard = { ...MOCK_DASHBOARD, companies: { items: [blocked], nextCursor: null } };
    await openDashboard();
    expect(within(tableRow(blocked.companyName)).getByText('ДДС за 11.2026, срок след 14 дни, 1 блокираща находка')).toBeTruthy();
  });
});

describe('К7, К8, К12: „Днес“', () => {
  test('К7: of 12 red and yellow companies „Днес“ shows the 10 of the server, in its order, with the label; „Виж всички (12)“ filters the list to the red and yellow ones', async () => {
    const twelve = Array.from({ length: 12 }, (_, i) => company(i + 1, { state: i % 2 === 0 ? 'red' : 'yellow' }));
    state.dashboard = {
      ...MOCK_DASHBOARD,
      counts: { red: 6, yellow: 6, green: 1, total: 13 },
      today: twelve.slice(0, 10),
      companies: { items: [...twelve, MOCK_DASHBOARD_GREEN], nextCursor: null },
    };
    state.byQuery.set('red_yellow', { ...state.dashboard, companies: { items: twelve, nextCursor: null } });
    await openDashboard();
    const today = region(T.today);
    const rows = within(today).getAllByRole('listitem');
    expect(rows).toHaveLength(10);
    expect(rows.map((r) => within(r).getAllByText(/^Фирма /)[0]?.textContent)).toEqual(twelve.slice(0, 10).map((c) => c.companyName));
    expect(within(rows[0] ?? today).getByText(T.urgent, { exact: true })).toBeTruthy();
    expect(within(rows[1] ?? today).getByText(T.work, { exact: true })).toBeTruthy();
    expect(within(today).queryByText(MOCK_DASHBOARD_GREEN.companyName)).toBeNull();
    fireEvent.click(within(today).getByRole('button', { name: T.seeAll(12) }));
    await waitFor(() => expect(lastQuery()?.get('state')).toBe('red_yellow'), WAIT);
    await waitFor(() => expect(within(table()).queryByText(MOCK_DASHBOARD_GREEN.companyName)).toBeNull(), WAIT);
    // The filter shows on the tiles: „Спешно“ and „Има работа“ are pressed; a click on one of them removes it (К21).
    expect([tile(T.red), tile(T.yellow), tile(T.green)].map((x) => x.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'false']);
    fireEvent.click(tile(T.yellow));
    await waitFor(() => expect(within(table()).getByText(MOCK_DASHBOARD_GREEN.companyName)).toBeTruthy(), WAIT);
  });

  test('К8: „Отвори“ of a row of „Днес“ opens the deadlines of the company', async () => {
    await openDashboard();
    const row = listRow(region(T.today), MOCK_DASHBOARD_RED.companyName);
    expect(within(row).getByText(T.vat09)).toBeTruthy();
    const open = within(row).getByRole('link', { name: T.open });
    expect(open.getAttribute('href')).toBe(`/c/${MOCK_DASHBOARD_IDS.red}/deadlines`);
    fireEvent.click(open);
    await waitFor(() => expect(window.location.pathname).toBe(`/c/${MOCK_DASHBOARD_IDS.red}/deadlines`), WAIT);
  });

  test('К12: with no red and yellow company „Днес“ says „Днес няма спешна работа“', async () => {
    state.dashboard = {
      ...MOCK_DASHBOARD,
      counts: { red: 0, yellow: 0, green: 1, total: 1 },
      today: [],
      companies: { items: [MOCK_DASHBOARD_GREEN], nextCursor: null },
    };
    await openDashboard();
    expect(within(region(T.today)).getByText(T.noToday)).toBeTruthy();
    expect(within(region(T.today)).queryByRole('button')).toBeNull();
  });
});

describe('К10, К12: the search', () => {
  test('К10: typing „фирма а“ asks the server with q; К12: no match says „Няма фирми по търсенето“', async () => {
    state.byQuery.set('q:фирма з', { ...MOCK_DASHBOARD, companies: { items: [MOCK_DASHBOARD_GREEN], nextCursor: null } });
    state.byQuery.set('q:няма такава', { ...MOCK_DASHBOARD, companies: { items: [], nextCursor: null } });
    await openDashboard();
    const box = screen.getByRole('searchbox', { name: T.search });
    fireEvent.change(box, { target: { value: 'фирма з' } });
    await waitFor(() => expect(lastQuery()?.get('q')).toBe('фирма з'), WAIT);
    await waitFor(() => expect(within(table()).queryByText(MOCK_DASHBOARD_RED.companyName)).toBeNull(), WAIT);
    expect(within(table()).getByText(MOCK_DASHBOARD_GREEN.companyName)).toBeTruthy();
    fireEvent.change(box, { target: { value: 'няма такава' } });
    expect(await screen.findByText(T.noMatch, {}, WAIT)).toBeTruthy();
    // The blocks above the list stay: the search is of the list (A1-tablo--tarsene-prazno.png).
    expect(region(T.today)).toBeTruthy();
  });

  test('К12: a workspace without companies says „Още нямаш фирми“ and „Добави фирма“', async () => {
    state.dashboard = { ...MOCK_DASHBOARD, counts: { red: 0, yellow: 0, green: 0, total: 0 }, today: [], later: [], companies: { items: [], nextCursor: null } };
    cleanup();
    window.history.replaceState(null, '', '/');
    vi.resetModules();
    const { App } = await import('../../app/app');
    render(<App />);
    // INV-211: an empty workspace opens on „Добави първата си фирма“ until „Към таблото“.
    fireEvent.click(await screen.findByRole('link', { name: T.toDashboard }, WAIT));
    await screen.findByRole('heading', { level: 1, name: T.title }, WAIT);
    expect(screen.getByText(T.empty)).toBeTruthy();
    expect(screen.getByRole('link', { name: T.addCompany })).toBeTruthy();
  });
});

describe('К9, К17, К19, К20, К22, К25: „Следващите 7 дни“', () => {
  const week: UpcomingDeadline[] = [
    upcoming({ ruleCode: 'nssi_appendix_9', reminder: true, dueDate: '2026-11-30', daysLeft: 0, period: '2026-10' }),
    upcoming({
      ruleCode: 'vat_return',
      period: '2026-10',
      dueDate: '2026-12-01',
      daysLeft: 1,
      movedFrom: '2026-11-28',
      movedBecause: 'saturday',
      companyCount: 12,
      companies: [
        { companyId: ID(1), companyName: 'Фирма А ЕООД' },
        { companyId: ID(2), companyName: 'Фирма Б ООД' },
        { companyId: ID(3), companyName: 'Фирма В ЕООД' },
      ],
    }),
    upcoming({
      ruleCode: 'cit_annual_return',
      reminder: true,
      period: '2026-12',
      dueDate: '2026-12-02',
      daysLeft: 2,
      companyCount: 2,
      companies: [
        { companyId: ID(1), companyName: 'Фирма А ЕООД' },
        { companyId: ID(2), companyName: 'Фирма Б ООД' },
      ],
    }),
  ];
  const later: UpcomingDeadline[] = [
    upcoming({}),
    upcoming({ ruleCode: 'vat_return', period: '2026-12', dueDate: '2026-12-21', daysLeft: 21, movedFrom: '2026-12-20', movedBecause: 'sunday' }),
    upcoming({ ruleCode: 'nra_forms_1_6', period: '2026-11', dueDate: '2026-12-29', daysLeft: 29, movedFrom: '2026-12-25', movedBecause: 'holiday' }),
  ];

  test('К19, К25: the days are „днес · пн 30.11“ (in orange), „утре · вт 01.12“, „ср 02.12“, small headings in capitals; „По-късно“ has the date before the name', async () => {
    state.dashboard = { ...MOCK_DASHBOARD, week, later };
    await openDashboard();
    const r = region(T.week);
    const labels = within(r).getAllByRole('heading', { level: 3 });
    expect(labels.map((l) => l.textContent)).toEqual(['днес · пн 30.11', 'утре · вт 01.12', 'ср 02.12', T.later]);
    for (const l of labels) expect(l.getAttribute('data-slot')).toBe('section-label');
    expect(labels[0]?.className).toContain('text-primary-text'); // К25: today in orange
    expect(labels[1]?.className).not.toContain('text-primary-text');
    expect(within(r).getByText('14.12 · ДДС за 11.2026', { exact: true })).toBeTruthy();
  });

  test('К19: with no deadline in the 7 days it says „Няма срокове тази седмица.“ and „По-късно“ stays', async () => {
    await openDashboard();
    const r = region(T.week);
    expect(within(r).getByText(T.noWeek)).toBeTruthy();
    expect(within(r).getByRole('heading', { level: 3, name: T.later })).toBeTruthy();
    expect(within(r).getByText('14.12 · ДДС за 11.2026', { exact: true })).toBeTruthy();
  });

  test('К17: 12 companies on one deadline: one row „ДДС за 10.2026“ and „12 фирми: Фирма А ЕООД, Фирма Б ООД, Фирма В ЕООД и др.“, each name a link to the deadlines of the company', async () => {
    state.dashboard = { ...MOCK_DASHBOARD, week, later };
    await openDashboard();
    const row = listRow(region(T.week), 'ДДС за 10.2026');
    expect(row.textContent).toContain('12 фирми: Фирма А ЕООД, Фирма Б ООД, Фирма В ЕООД и др.');
    const links = within(row).getAllByRole('link');
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
      ['Фирма А ЕООД', `/c/${ID(1)}/deadlines`],
      ['Фирма Б ООД', `/c/${ID(2)}/deadlines`],
      ['Фирма В ЕООД', `/c/${ID(3)}/deadlines`],
    ]);
  });

  test('К17: two companies: „2 фирми: Фирма А ЕООД, Фирма Б ООД“, without „и др.“; one company: its name and „Отвори“ to its deadlines', async () => {
    state.dashboard = { ...MOCK_DASHBOARD, week, later };
    await openDashboard();
    const two = listRow(region(T.week), 'ГДД за 2026');
    expect(two.textContent).toContain('2 фирми: Фирма А ЕООД, Фирма Б ООД');
    expect(two.textContent).not.toContain('и др.');
    expect(within(two).queryByRole('link', { name: T.open })).toBeNull();
    const one = listRow(region(T.week), '14.12 · ДДС за 11.2026');
    expect(within(one).getByText(MOCK_DASHBOARD_GREEN.companyName, { exact: true })).toBeTruthy();
    const open = within(one).getByRole('link', { name: T.open });
    expect(open.getAttribute('href')).toBe(`/c/${MOCK_DASHBOARD_IDS.green}/deadlines`);
    expect(open.className).toContain('bg-inverse');
  });

  test('К20: a moved deadline says why: „28.11 е събота“, „20.12 е неделя“, „25.12 е почивен ден“', async () => {
    state.dashboard = { ...MOCK_DASHBOARD, week, later };
    await openDashboard();
    const r = region(T.week);
    expect(listRow(r, 'ДДС за 10.2026').textContent).toContain('28.11 е събота');
    expect(listRow(r, '21.12 · ДДС за 12.2026').textContent).toContain('20.12 е неделя');
    expect(listRow(r, '29.12 · обр. 1 и обр. 6 за 11.2026').textContent).toContain('25.12 е почивен ден');
    expect(listRow(r, '14.12 · ДДС за 11.2026').textContent).not.toContain(' е ');
  });

  test('К22: three deadlines in the 7 days: „3 срока“ next to the title; one: „1 срок“; none: no count', async () => {
    state.dashboard = { ...MOCK_DASHBOARD, week, later };
    await openDashboard();
    const title = within(region(T.week)).getByRole('heading', { level: 2, name: T.week });
    // Next to the title: in the head of the card, with it.
    expect(title.closest('[data-slot="card-header"]')?.textContent).toBe(`${T.week}3 срока`);
    cleanup();
    state.dashboard = { ...MOCK_DASHBOARD, week: week.slice(0, 1), later };
    await openDashboard();
    expect(within(region(T.week)).getByText('1 срок', { exact: true })).toBeTruthy();
    cleanup();
    state.dashboard = MOCK_DASHBOARD;
    await openDashboard();
    expect(within(region(T.week)).queryByText(/^\d+ срок/)).toBeNull();
  });

  test('К9, К25: the chips: „НАП“ for ДДС and обр. 1 и обр. 6, „НОИ“ for Приложение 9, „напомняне“ for a reminder', async () => {
    state.dashboard = { ...MOCK_DASHBOARD, week, later };
    await openDashboard();
    const r = region(T.week);
    expect(within(listRow(r, 'ДДС за 10.2026')).getByText(T.nap, { exact: true })).toBeTruthy();
    expect(within(listRow(r, '29.12 · обр. 1 и обр. 6 за 11.2026')).getByText(T.nap, { exact: true })).toBeTruthy();
    expect(within(listRow(r, 'Приложение 9 към НОИ')).getByText(T.noi, { exact: true })).toBeTruthy();
    expect(within(listRow(r, 'ГДД за 2026')).getByText(T.reminder, { exact: true })).toBeTruthy();
  });

  test('К25: „Днес“ and „Следващите 7 дни“ are white cards with a title; the deadlines are grey rows with a bold title and a muted line', async () => {
    state.dashboard = { ...MOCK_DASHBOARD, week, later };
    await openDashboard();
    for (const name of [T.today, T.week]) {
      const r = region(name);
      expect(r.getAttribute('data-slot')).toBe('card');
      expect(within(r).getByRole('heading', { level: 2, name })).toBeTruthy();
    }
    const row = listRow(region(T.week), 'ДДС за 10.2026');
    expect(row.className).toContain('bg-muted');
  });
});

describe('К14: the dashboard follows the server', () => {
  test('К14: on the return to the tab it asks the server again at once', async () => {
    await openDashboard();
    await waitFor(() => expect(state.queries.length).toBeGreaterThan(0), WAIT);
    const before = state.queries.length;
    state.dashboard = { ...MOCK_DASHBOARD, companies: { items: [{ ...MOCK_DASHBOARD_YELLOW, state: 'green', nextAction: null }], nextCursor: null } };
    window.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(state.queries.length).toBeGreaterThan(before), WAIT);
    await waitFor(() => expect(within(tableRow(MOCK_DASHBOARD_YELLOW.companyName)).getByText(T.fine, { exact: true })).toBeTruthy(), WAIT);
  });
});
