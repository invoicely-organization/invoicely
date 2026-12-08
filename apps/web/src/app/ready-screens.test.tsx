// @vitest-environment jsdom
// INV-217 "Готовите екрани по прототипа": the start of every ready screen after the login is PageHeader (the link back,
// the title, the muted line) with one main (orange) action, from the shared components. К1–К7, К9 and the order of К10
// in jsdom, the whole app (App) rendered at the address of each screen, the api answered by MSW. К8 (the logo before the
// login) is in screens/guest-layout/guest-layout.test.tsx; the look in a real browser (375 px, the keyboard, axe, the
// toast) and К11 are in e2e/scenarios/inv217-gotovi-ekrani.spec.ts and the scenarios it names.
//
// The data is the one of the task: Фирма А ЕООД, ЕИК 175074752, „Води се от 01.12.2026“, in the workspace
// „Мария Тестова“.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { dashboardOf } from '../services/mocks/dashboard.mocks';
import { setupServer } from 'msw/node';
import { toast as sonnerToast } from 'sonner';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { sequencesHandlers } from '../services/mocks/sequences.mocks';

vi.mock('../helpers/auth/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../helpers/auth/auth')>();
  return { ...actual, hasSession: async () => true, accessToken: async () => null, sessionEmail: async () => 'maria@kantora-test.test' };
});

// An address nobody really reaches: MSW answers it.
const API_URL = 'https://api-probe217.invoicely-test.example.bg';

const WORKSPACE_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d2170';
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d2171';
const ME = {
  id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d2172',
  email: 'maria@kantora-test.test',
  fullName: 'Мария Тестова',
  workspaces: [{ id: WORKSPACE_ID, name: 'Мария Тестова', role: 'workspace_owner' }],
};
const WORKSPACE = { id: WORKSPACE_ID, name: 'Мария Тестова', version: 1, updatedAt: '2026-11-30T08:00:00Z', updatedBy: { id: ME.id, fullName: ME.fullName } };
const COMPANY = {
  id: COMPANY_ID,
  workspaceId: WORKSPACE_ID,
  eik: '175074752',
  name: 'Фирма А ЕООД',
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
  startDate: '2026-12-01',
  registeredOn: null,
  startDateLocked: false,
  version: 1,
  role: 'workspace_owner',
  updatedAt: '2026-11-30T08:00:00Z',
  updatedBy: { id: ME.id, fullName: ME.fullName },
};

// Texts of the task, exactly as written there.
const T = {
  back: 'Табло', // the table: „Връзка назад“
  cardTitle: 'Данни на фирмата', // К1
  cardLine: 'Фирма А ЕООД · ЕИК 175074752 · Води се от 01.12.2026', // К1
  save: 'Запиши', // К2, К4
  addAccount: 'Добави сметка', // К2
  savedCard: 'Промените са записани.', // К2
  noAccess: 'Нямаш достъп до тази фирма', // К3
  toDashboard: 'Към таблото', // К3, К7
  loadError: 'Фирмата не се зареди', // К3
  retry: 'Опитай пак', // К3
  workspaceTitle: 'Кантора', // К4
  workspaceLine: 'Мария Тестова', // К4
  team: 'Екип', // К4
  savedWorkspace: 'Записано', // К4
  numberingTitle: 'Номерация', // К5
  numberingLine: 'Фирма А ЕООД', // К5
  explanation:
    'Ако фирмата е издавала документи в друг софтуер, въведи следващия номер след последния издаден там. Началният номер се задава веднъж.', // К5: „както досега“ (INV-161)
  invoices: 'Фактури и известия', // К5: the rows of the sequences, as before (INV-161)
  addCompanyTitle: 'Добави фирма', // К6 (INV-210 К12)
  addCompanyLead: 'Въведи ЕИК. Името и адресът идват от VIES.', // К6 (INV-210 К12)
  find: 'Намери', // К6
  firstTitle: 'Добави първата си фирма', // К6 (INV-211 К11)
  notFoundTitle: 'Няма такава страница', // К7
  notFoundLine: 'Адресът не съществува или е преместен.', // К7
  toCompanies: 'Към фирмите', // К7: „Връзката „Към фирмите“ я няма“
};

const WAIT = { timeout: 5_000 };

// What the screens asked of the api, and what it answers this time.
const state = { companyStatus: 200, companyPatches: [] as unknown[], workspacePatches: [] as unknown[], companyGets: 0 };

function apiError(status: number, code: string, message: string) {
  return HttpResponse.json({ error: { code, message } }, { status });
}

const server = setupServer(
  http.get(`${API_URL}/api/v1/me`, () => HttpResponse.json(ME)),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId`, () => HttpResponse.json(WORKSPACE)),
  http.patch(`${API_URL}/api/v1/workspaces/:workspaceId`, async ({ request }) => {
    const body = (await request.json()) as { name: string };
    state.workspacePatches.push(body);
    return HttpResponse.json({ ...WORKSPACE, name: body.name, version: WORKSPACE.version + 1 });
  }),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/members`, () => HttpResponse.json({ items: [], nextCursor: null })),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/invitations`, () => HttpResponse.json({ items: [], nextCursor: null })),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/dashboard`, () => HttpResponse.json(dashboardOf([]))),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/transfers`, () => HttpResponse.json({ items: [], nextCursor: null })),
  http.get(`${API_URL}/api/v1/companies/:companyId`, () => {
    state.companyGets += 1;
    if (state.companyStatus === 403) return apiError(403, 'FORBIDDEN', T.noAccess);
    if (state.companyStatus === 500) return apiError(500, 'INTERNAL', 'Грешка');
    return HttpResponse.json(COMPANY);
  }),
  http.patch(`${API_URL}/api/v1/companies/:companyId`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    state.companyPatches.push(body);
    return HttpResponse.json({ ...COMPANY, ...body, version: COMPANY.version + 1 });
  }),
  http.get(`${API_URL}/api/v1/companies/:companyId/findings`, () => HttpResponse.json({ items: [], nextCursor: null })),
  http.get(`${API_URL}/api/v1/companies/:companyId/bank-accounts`, () => HttpResponse.json({ items: [], nextCursor: null })),
  http.get(`${API_URL}/api/v1/companies/:companyId/transfers`, () => HttpResponse.json({ items: [], nextCursor: null })),
  ...sequencesHandlers,
);

beforeAll(() => {
  vi.stubEnv('VITE_API_URL', API_URL);
  server.listen();
});

afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  state.companyStatus = 200;
  state.companyPatches = [];
  state.workspacePatches = [];
  state.companyGets = 0;
  window.sessionStorage.clear();
  window.localStorage.clear();
});

afterEach(() => {
  server.resetHandlers();
  cleanup();
  sonnerToast.dismiss(); // sonner keeps its toasts outside the app: the next test must not see this one's message
});

// A fresh app at an address: new modules (router, cache).
async function openApp(path: string): Promise<void> {
  cleanup();
  window.history.replaceState(null, '', path);
  vi.resetModules();
  const { App } = await import('./app');
  const app: ReactElement = <App />;
  render(app);
}

function classes(el: Element): string[] {
  return (el.getAttribute('class') ?? '').split(/\s+/);
}

// The buttons and links of the screen in the main (orange) colour of the theme.
function orange(): string[] {
  return [...document.querySelectorAll<HTMLElement>('main button, main a')]
    .filter((el) => classes(el).includes('bg-primary'))
    .map((el) => (el.textContent ?? '').trim());
}

function follows(a: Node, b: Node): boolean {
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

// К1, К4, К5, К9, К10: the start of a screen: the link back to "/" (when it has one), the one h1 with the title and
// the muted line under it, in this order, before everything else of the screen; nothing else of the screen comes
// before the link back in the order of Tab.
async function expectHeader(title: string, line: string | null, back: boolean): Promise<HTMLElement> {
  const main = await screen.findByRole('main', undefined, WAIT);
  const h1 = await within(main).findByRole('heading', { level: 1, name: title }, WAIT);
  const all = document.querySelectorAll('h1');
  expect([...all].map((el) => el.textContent)).toEqual([title]); // К9: one h1, the title of the table
  let muted: HTMLElement | null = null;
  if (line !== null) {
    muted = await waitFor(() => {
      const found = [...main.querySelectorAll<HTMLElement>('p')].find((p) => p.textContent === line);
      if (found === undefined) throw new Error(`no line "${line}" on the screen`);
      return found;
    }, WAIT);
    expect(classes(muted)).toContain('text-muted-foreground'); // a muted line
    expect(follows(h1, muted)).toBe(true); // under the title
  }
  const focusable = [...main.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')].filter(
    (el) => el.getAttribute('tabindex') !== '-1',
  );
  if (back) {
    const link = within(main).getByRole('link', { name: T.back });
    expect(link.getAttribute('href')).toBe('/'); // "Табло" leads to the dashboard
    expect(follows(link, h1)).toBe(true); // above the title
    expect(focusable[0]).toBe(link); // К10: Tab reaches it before the content
  } else {
    expect(within(main).queryByRole('link', { name: T.back })).toBeNull();
  }
  return h1;
}

describe('„Данни на фирмата“', { timeout: 30_000 }, () => {
  test('К1, К9, К10: /c/{companyId} of Фирма А ЕООД opens with "Табло" to /, the title "Данни на фирмата" and under it "Фирма А ЕООД · ЕИК 175074752 · Води се от 01.12.2026"; the name is not the title', async () => {
    await openApp(`/c/${COMPANY_ID}`);
    await expectHeader(T.cardTitle, T.cardLine, true);
    expect(screen.queryByRole('heading', { name: COMPANY.name })).toBeNull(); // К1: "Името на фирмата вече не е заглавието"
  });

  test('К2: the only orange button is "Запиши" of the form; "Добави сметка" is white with an outline', async () => {
    await openApp(`/c/${COMPANY_ID}`);
    await expectHeader(T.cardTitle, T.cardLine, true);
    const add = await screen.findByRole('button', { name: T.addAccount }, WAIT);
    expect(orange()).toEqual([T.save]); // К2: "единственият оранжев бутон е „Запиши“"
    expect(classes(add)).toContain('inset-shadow-line'); // white with an outline (components/button `outline`)
    expect(classes(add)).toContain('bg-background');
  });

  test('К2: a saved change shows the toast "Промените са записани." and the screen stays', async () => {
    await openApp(`/c/${COMPANY_ID}`);
    await expectHeader(T.cardTitle, T.cardLine, true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Телефон' }), { target: { value: '+359 2 000 0001' } });
    fireEvent.click(screen.getByRole('button', { name: T.save }));
    expect(await screen.findByText(T.savedCard, undefined, WAIT)).toBeTruthy(); // К2
    expect(state.companyPatches).toEqual([{ phone: '+359 2 000 0001', version: 1 }]);
    expect(window.location.pathname).toBe(`/c/${COMPANY_ID}`); // К2: "оставам на екрана"
    expect(screen.getByRole('heading', { level: 1, name: T.cardTitle })).toBeTruthy();
  });

  test('К3: without an access "Нямаш достъп до тази фирма" and "Към таблото" to /, without the header with the data of the company', async () => {
    state.companyStatus = 403;
    await openApp(`/c/${COMPANY_ID}`);
    const main = await screen.findByRole('main', undefined, WAIT);
    expect(await within(main).findByText(T.noAccess, undefined, WAIT)).toBeTruthy(); // К3
    const link = within(main).getByRole('link', { name: T.toDashboard });
    expect(link.getAttribute('href')).toBe('/'); // К3
    expect(within(main).queryByRole('heading', { level: 1 })).toBeNull(); // К3: "без заглавната част"
    expect(within(main).queryByText(/Фирма А ЕООД|175074752|Води се от/)).toBeNull(); // nothing of the company
    expect(within(main).queryByRole('button', { name: T.retry })).toBeNull(); // not the error that is tried again
  });

  test('К3: a company that does not load shows "Фирмата не се зареди" and "Опитай пак", which asks again', async () => {
    state.companyStatus = 500;
    await openApp(`/c/${COMPANY_ID}`);
    const main = await screen.findByRole('main', undefined, WAIT);
    expect(await within(main).findByText(T.loadError, undefined, { timeout: 15_000 })).toBeTruthy(); // К3
    const before = state.companyGets;
    state.companyStatus = 200;
    fireEvent.click(within(main).getByRole('button', { name: T.retry })); // К3
    await expectHeader(T.cardTitle, T.cardLine, true);
    expect(state.companyGets).toBeGreaterThan(before);
  });
});

describe('„Кантора“', { timeout: 30_000 }, () => {
  test('К4, К9, К10: /workspace opens with "Табло", the title "Кантора" and under it the name of the workspace "Мария Тестова"', async () => {
    await openApp('/workspace');
    await expectHeader(T.workspaceTitle, T.workspaceLine, true);
  });

  test('К4: the only orange button is "Запиши" by the name; "Екип" is white with an outline; after the save the toast is "Записано"', async () => {
    await openApp('/workspace');
    await expectHeader(T.workspaceTitle, T.workspaceLine, true);
    expect(orange()).toEqual([T.save]); // К4
    const team = screen.getByRole('link', { name: T.team });
    expect(classes(team)).toContain('inset-shadow-line'); // white with an outline
    fireEvent.change(screen.getByRole('textbox', { name: 'Име на кантората' }), { target: { value: 'Счетоводна кантора Тест' } });
    fireEvent.click(screen.getByRole('button', { name: T.save }));
    expect(await screen.findByText(T.savedWorkspace, undefined, WAIT)).toBeTruthy(); // К4: "тостът е „Записано“"
    expect(state.workspacePatches).toEqual([{ name: 'Счетоводна кантора Тест', version: 1 }]);
    expect(window.location.pathname).toBe('/workspace');
  });
});

describe('„Номерация“', { timeout: 30_000 }, () => {
  test('К5, К9, К10: „Номерация“ of Фирма А ЕООД opens with "Табло", the title "Номерация" and under it "Фирма А ЕООД"; the explanation and the sequences as before', async () => {
    await openApp(`/c/${COMPANY_ID}/numbering`);
    const h1 = await expectHeader(T.numberingTitle, T.numberingLine, true);
    const sequence = await screen.findByRole('region', { name: T.invoices }, WAIT); // К5: the rows as before
    const explanation = screen.getByText(T.explanation); // К5: the explanation as before
    expect(follows(h1, explanation)).toBe(true);
    expect(follows(explanation, sequence)).toBe(true); // above the sequences
  });
});

describe('„Добави фирма“ and „Добави първата си фирма“', { timeout: 30_000 }, () => {
  test('К6, К9, К10: „Добави фирма“ opens with "Табло", the title and the muted line of INV-210 К12; "Намери" is the only orange button', async () => {
    await openApp('/companies/new');
    await expectHeader(T.addCompanyTitle, T.addCompanyLead, true);
    expect(orange()).toEqual([T.find]);
  });

  test('К6, К9: „Добави първата си фирма“ has the title and the muted line of INV-211 К11 and "Към таблото" with them, without a link back', async () => {
    await openApp('/');
    const h1 = await expectHeader(T.firstTitle, T.addCompanyLead, false);
    const link = screen.getByRole('link', { name: T.toDashboard });
    const field = screen.getByRole('textbox', { name: 'ЕИК' });
    expect(follows(link, field)).toBe(true); // with the title, before the form
    expect(follows(h1, link)).toBe(true);
    expect(orange()).toEqual([T.find]);
  });
});

describe('„Няма такава страница“', { timeout: 30_000 }, () => {
  test('К7, К9: an address that does not exist (/nyama) shows "Няма такава страница", under it "Адресът не съществува или е преместен." and one orange "Към таблото" to /; "Към фирмите" is not there', async () => {
    await openApp('/nyama');
    await expectHeader(T.notFoundTitle, T.notFoundLine, false);
    expect(orange()).toEqual([T.toDashboard]); // К7: one orange button
    expect(screen.getByRole('link', { name: T.toDashboard }).getAttribute('href')).toBe('/');
    expect(screen.queryByText(T.toCompanies)).toBeNull(); // К7
  });
});
