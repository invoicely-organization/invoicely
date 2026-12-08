// @vitest-environment jsdom
// INV-90 „Превключвам фирма от падащо меню горе“: К1–К6, К8–К10 and К12–К17, the whole app (App) rendered in jsdom with
// the api answered by MSW. The same in a real browser against the local stack (the keyboard with Enter, axe, the
// visible focus, 375 px, the colleague removed from the workspace, the Playwright test of К7) is in
// e2e/scenarios/s16-prevklyuchvam-firma.spec.ts, s06-chuzhda-kantora.inv-90.spec.ts and inv90-prevklyuchvatel.spec.ts.
//
// Contract this test assumes: the api is not changed. GET /me, GET /workspaces/{workspaceId}/dashboard?q= (the firms
// of the user with name and ЕИК; the search is done by the api) and the routes of the card (GET /companies/{id}, its
// findings, bank accounts, periods and chart of accounts). The menu is the panel of components Popover (role "dialog"),
// opened by the pill of components FirmPill (aria-haspopup="dialog") in the top bar; each group of firms is a list named
// by its label.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { dashboardOf } from '../../services/mocks/dashboard.mocks';
import { handlers } from '../../services/mocks/handlers';
import { rememberCompany } from './recent-companies';

vi.mock('../../helpers/auth/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../helpers/auth/auth')>();
  return { ...actual, hasSession: async () => true, accessToken: async () => null, sessionEmail: async () => 'maria@kantora-test.test' };
});

// An address nobody really reaches: MSW answers it.
const API_URL = 'https://api-probe90.invoicely-test.example.bg';

const WORKSPACE_ID = '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d9001';
const USER_ID = '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d9002';
const ME = {
  id: USER_ID,
  email: 'maria@kantora-test.test',
  fullName: 'Мария Тестова',
  workspaces: [{ id: WORKSPACE_ID, name: 'Тестова кантора', role: 'workspace_owner' }],
};

interface Firm {
  readonly companyId: string;
  readonly companyName: string;
  readonly eik: string;
  readonly role: 'accountant';
  readonly phone: string;
}

// Made-up firms with ЕИК of a valid check digit (e2e/support/companies.ts).
const firm = (n: number, companyName: string, eik: string, phone: string): Firm => ({
  companyId: `0193e5a2-7b3c-7d4e-8f50-6a7b8c9d91${String(n).padStart(2, '0')}`,
  companyName,
  eik,
  role: 'accountant',
  phone,
});
const FIRMA_A = firm(1, 'Фирма А ЕООД', '203456783', '+359 2 000 0000');
const FIRMA_B = firm(2, 'Фирма Б ООД', '204561239', '+359 32 000 000');
const FIRMA_V = firm(3, 'Фирма В ЕООД', '205123457', '+359 52 000 000');
const FIRMA_G = firm(4, 'Фирма Г ЕООД', '204567893', '+359 56 000 000');
const FIRMA_D = firm(5, 'Фирма Д ЕООД', '207345613', '+359 62 000 000');
const FIRMA_E = firm(6, 'Фирма Е ЕООД', '208456125', '+359 64 000 000');
const ALL = [FIRMA_A, FIRMA_B, FIRMA_V, FIRMA_G, FIRMA_D, FIRMA_E];
// The state of each firm on the dashboard (INV-88): Фирма А is red, Фирма Б yellow, the others green.
const STATES = new Map<string, 'red' | 'yellow' | 'green'>([
  [FIRMA_A.companyId, 'red'],
  [FIRMA_B.companyId, 'yellow'],
]);
// A firm of another workspace (К9): the api never gives it to this user.
const FOREIGN = firm(9, 'Фирма Ж ЕООД', '175074752', '+359 2 999 9999');

// Texts of the task, exactly as written there.
const T = {
  allFirms: 'Всички фирми', // К1, К4, К12, К15
  allFirmsHint: 'Таблото и сроковете', // К12
  search: 'Търси фирма или ЕИК', // К12
  recent: 'Последно отворени', // К5, К16
  firms: 'Фирми', // К16
  noMatch: 'Няма фирми по търсенето', // К10
  noFirms: 'Още нямаш фирми', // К10
  eik: (eik: string) => `ЕИК ${eik}`, // К13
  unsaved: 'Имаш незаписани промени. Да ги откажа ли?', // К6
  stay: 'Остани', // К6
  discard: 'Откажи промените', // К6
  product: 'Invoicely', // К15
  phone: 'Телефон', // the field of the card (INV-82)
  name: 'Име', // the field of the card (INV-82)
};

const WAIT = { timeout: 5_000 };
vi.setConfig({ testTimeout: 30_000 });

const state = {
  companies: ALL as readonly Firm[],
  dashboardDelayMs: 0,
  queries: [] as string[],
  requests: [] as string[],
};

function companyOf(f: Firm) {
  return {
    id: f.companyId, workspaceId: WORKSPACE_ID, eik: f.eik, name: f.companyName, vatNumber: null, vatRegisteredFrom: null,
    street: null, streetNo: null, city: null, postalCode: null, region: null, country: 'BG', phone: f.phone, email: null,
    startDate: '2026-11-01', registeredOn: null, startDateLocked: false, version: 1, role: f.role,
    updatedAt: '2026-11-30T08:00:00Z', updatedBy: { id: USER_ID, fullName: ME.fullName },
  };
}

const forbidden = () => HttpResponse.json({ error: { code: 'FORBIDDEN', message: 'Нямаш достъп до тази фирма' } }, { status: 403 });

const server = setupServer(
  http.get(`${API_URL}/api/v1/me`, () => HttpResponse.json(ME)),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/dashboard`, async ({ request }) => {
    if (state.dashboardDelayMs > 0) await delay(state.dashboardDelayMs);
    const q = new URL(request.url).searchParams.get('q') ?? '';
    state.queries.push(q);
    const needle = q.trim().toLocaleLowerCase('bg');
    const items = state.companies
      .filter((c) => needle === '' || c.companyName.toLocaleLowerCase('bg').includes(needle) || c.eik.includes(needle))
      .map(({ companyId, companyName, eik, role }) => ({ companyId, companyName, eik, role, state: STATES.get(companyId) ?? 'green' }));
    // The answer of the contract (INV-88): the firms with their state.
    return HttpResponse.json(dashboardOf(items));
  }),
  http.get(`${API_URL}/api/v1/companies/:companyId`, ({ params }) => {
    const f = state.companies.find((c) => c.companyId === params['companyId']);
    return f === undefined ? forbidden() : HttpResponse.json(companyOf(f));
  }),
  http.get(`${API_URL}/api/v1/companies/:companyId/findings`, () => HttpResponse.json({ items: [], nextCursor: null })),
  ...handlers,
);

beforeAll(() => {
  vi.stubEnv('VITE_API_URL', API_URL);
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    state.requests.push(`${request.method} ${url.pathname}`);
  });
  server.listen();
});

afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  state.companies = ALL;
  state.dashboardDelayMs = 0;
  state.queries = [];
  state.requests = [];
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

// A fresh app at an address, as after opening the address in the browser.
async function openApp(path: string): Promise<void> {
  cleanup();
  window.history.replaceState(null, '', path);
  vi.resetModules();
  const { App } = await import('../../app/app');
  const app: ReactElement = <App />;
  render(app);
}

const card = (f: Firm) => `/c/${f.companyId}`;
const banner = () => screen.getByRole('banner');

// The pill of the switcher in the top bar (components FirmPill: a button that opens a panel).
function switcher(): HTMLElement {
  const el = banner().querySelector<HTMLElement>('button[aria-haspopup="dialog"]');
  if (el === null) throw new Error('no switcher in the top bar');
  return el;
}

async function switcherReads(text: string): Promise<HTMLElement> {
  await waitFor(() => expect(switcher().textContent).toBe(text), WAIT);
  return switcher();
}

// The search field of the menu: the one in the floating panel (role "dialog"); on "/" the dashboard has a search field
// of the same name (INV-88 К18).
const menuSearchFields = () =>
  screen.queryAllByRole('searchbox', { name: T.search }).filter((f) => f.closest('[role="dialog"]') !== null);

// The open menu: the floating panel (role "dialog") with the search field.
function menu(): HTMLElement {
  const box = menuSearchFields()[0]?.closest<HTMLElement>('[role="dialog"]') ?? null;
  if (box === null) throw new Error('the search field is not in a panel');
  return box;
}

async function openMenu(): Promise<HTMLElement> {
  await act(async () => {
    fireEvent.click(switcher());
  });
  await waitFor(() => expect(menuSearchFields()).toHaveLength(1), WAIT);
  return menu();
}

// The row of a firm in the menu: a button with the name of the firm.
const row = (box: HTMLElement, f: Firm) => within(box).getByRole('button', { name: new RegExp(f.companyName) });
const allFirmsRow = (box: HTMLElement) => within(box).getByRole('button', { name: new RegExp(`^${T.allFirms}`) });
const group = (box: HTMLElement, label: string) => within(box).getByRole('list', { name: label });
const namesIn = (list: HTMLElement) =>
  within(list)
    .getAllByRole('button')
    .map((b) => ALL.concat(FOREIGN).find((f) => b.textContent?.includes(f.companyName))?.companyName ?? b.textContent);

async function search(text: string): Promise<void> {
  fireEvent.change(within(menu()).getByRole('searchbox', { name: T.search }), { target: { value: text } });
  await waitFor(() => expect(state.queries).toContain(text), WAIT);
}

async function choose(target: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(target);
  });
}

const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

// The card of the firm: INV-217 К1, К11: the title is „Данни на фирмата“ and the name of the firm starts the line under it.
const cardLineOf = (f: Firm) =>
  [...screen.getByRole('main').querySelectorAll('p')].find((p) => (p.textContent ?? '').startsWith(`${f.companyName} · `));

async function onCard(f: Firm): Promise<void> {
  await screen.findByRole('heading', { level: 1, name: 'Данни на фирмата' }, WAIT);
  await waitFor(() => expect(cardLineOf(f)).toBeTruthy(), WAIT);
  await waitFor(() => expect(window.location.pathname).toBe(card(f)), WAIT);
}

test('К1: on a screen of a firm the name of the firm is on top; a click opens the menu with the search field and my firms; on the dashboard the switcher reads „Всички фирми“', async () => {
  await openApp(card(FIRMA_A));
  await onCard(FIRMA_A);
  await switcherReads(FIRMA_A.companyName);
  const box = await openMenu();
  expect(within(box).getByRole('searchbox', { name: T.search })).toBeTruthy();
  for (const f of ALL) expect(row(box, f)).toBeTruthy();

  await openApp('/');
  await switcherReads(T.allFirms);
});

test('К1: on every section of a firm (/c/$companyId/...) the switcher shows the name of the firm', async () => {
  await openApp(`${card(FIRMA_B)}/periods`);
  await switcherReads(FIRMA_B.companyName);
  await openApp(`${card(FIRMA_B)}/chart-accounts`);
  await switcherReads(FIRMA_B.companyName);
});

test('К1: on a screen of a firm the pill never says „Всички фирми“ while the firms load: it waits, then shows the name', async () => {
  state.dashboardDelayMs = 400;
  await openApp(card(FIRMA_A));
  await waitFor(() => expect(banner().querySelector('[data-slot="skeleton"]')).not.toBeNull(), WAIT);
  expect(within(banner()).queryByText(T.allFirms)).toBeNull();
  await switcherReads(FIRMA_A.companyName);
  expect(banner().querySelector('[data-slot="skeleton"]')).toBeNull();
});

test('К1: on the address of a firm the user does not see, the pill shows „Всички фирми“, not the firm', async () => {
  await openApp(card(FOREIGN));
  await switcherReads(T.allFirms);
  expect(within(banner()).queryByText(FOREIGN.companyName)).toBeNull();
});

test('К2: „фирма б“ (a part of the name, any case) or the ЕИК shows only the matches, through GET /workspaces/{workspaceId}/dashboard?q= and no other route', async () => {
  await openApp(card(FIRMA_A));
  await onCard(FIRMA_A);
  const box = await openMenu();
  const from = state.requests.length;
  await search('фирма б');
  await waitFor(() => expect(namesIn(group(box, T.firms))).toEqual([FIRMA_B.companyName]), WAIT);
  await search(FIRMA_V.eik);
  await waitFor(() => expect(namesIn(group(box, T.firms))).toEqual([FIRMA_V.companyName]), WAIT);
  const searched = state.requests.slice(from);
  expect(searched.length).toBeGreaterThan(0);
  expect(searched.every((r) => r === `GET /api/v1/workspaces/${WORKSPACE_ID}/dashboard`)).toBe(true);
});

test('К3: the choice opens the same section of the new firm, without identifiers and filters', async () => {
  await openApp(`${card(FIRMA_A)}/periods?year=2026`);
  await switcherReads(FIRMA_A.companyName);
  const box = await openMenu();
  await choose(row(box, FIRMA_B));
  await waitFor(() => expect(window.location.pathname).toBe(`${card(FIRMA_B)}/periods`), WAIT);
  expect(window.location.search).toBe('');
  await switcherReads(FIRMA_B.companyName);
});

test('К3: from the card of Фирма А to the card of Фирма Б', async () => {
  await openApp(card(FIRMA_A));
  await onCard(FIRMA_A);
  await choose(row(await openMenu(), FIRMA_B));
  await onCard(FIRMA_B);
});

test('К4: „Всички фирми“ in the menu goes to the dashboard (/)', async () => {
  await openApp(`${card(FIRMA_A)}/chart-accounts`);
  await switcherReads(FIRMA_A.companyName);
  await choose(allFirmsRow(await openMenu()));
  await waitFor(() => expect(window.location.pathname).toBe('/'), WAIT);
  await switcherReads(T.allFirms);
});

test('К5: when I open Фирма А, then Фирма Б, then under „Последно отворени“ are Фирма Б and Фирма А, in this order', async () => {
  await openApp(card(FIRMA_A));
  await onCard(FIRMA_A);
  await choose(row(await openMenu(), FIRMA_B));
  await onCard(FIRMA_B);
  const box = await openMenu();
  expect(namesIn(group(box, T.recent))).toEqual([FIRMA_B.companyName, FIRMA_A.companyName]);
  // The rest are under „Фирми“, each firm once.
  expect(namesIn(group(box, T.firms))).toEqual([FIRMA_V, FIRMA_G, FIRMA_D, FIRMA_E].map((f) => f.companyName));
});

test('К5: at most 5 last opened firms are shown, the last opened first', async () => {
  for (const f of ALL) rememberCompany(USER_ID, f.companyId);
  await openApp('/');
  await switcherReads(T.allFirms);
  const box = await openMenu();
  expect(namesIn(group(box, T.recent))).toEqual(ALL.slice(-5).reverse().map((f) => f.companyName));
  expect(namesIn(group(box, T.firms))).toEqual([FIRMA_A.companyName]);
});

test('К6: with a change in the card of Фирма А not saved, choosing Фирма Б asks first; „Остани“ (the default) keeps me in Фирма А with the change, „Откажи промените“ opens Фирма Б without it', async () => {
  await openApp(card(FIRMA_A));
  await onCard(FIRMA_A);
  const phone = () => screen.getByRole('textbox', { name: T.phone });
  await waitFor(() => expect(phone()).toHaveProperty('value', FIRMA_A.phone), WAIT);
  fireEvent.change(phone(), { target: { value: '+359 2 111 1111' } });

  await choose(row(await openMenu(), FIRMA_B));
  const ask = await screen.findByRole('dialog', { name: T.unsaved }, WAIT);
  const stay = within(ask).getByRole('button', { name: T.stay });
  expect(within(ask).getByRole('button', { name: T.discard })).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(stay), WAIT); // „Остани“ (по подразбиране)
  await choose(stay);
  await waitFor(() => expect(screen.queryByRole('dialog', { name: T.unsaved })).toBeNull(), WAIT);
  expect(window.location.pathname).toBe(card(FIRMA_A));
  expect(phone()).toHaveProperty('value', '+359 2 111 1111');

  await choose(row(await openMenu(), FIRMA_B));
  const again = await screen.findByRole('dialog', { name: T.unsaved }, WAIT);
  await choose(within(again).getByRole('button', { name: T.discard }));
  await onCard(FIRMA_B);
  // К7: nothing of the form of Фирма А is in Фирма Б.
  await waitFor(() => expect(phone()).toHaveProperty('value', FIRMA_B.phone), WAIT);
  expect(screen.getByRole('textbox', { name: T.name })).toHaveProperty('value', FIRMA_B.companyName);
});

test('К6: the card of a firm without changes does not make the browser ask on a reload or when the tab is closed', async () => {
  await openApp(card(FIRMA_A));
  await onCard(FIRMA_A);
  const leave = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(leave);
  expect(leave.defaultPrevented).toBe(false);
});

test('К6: without a change the choice of another firm does not ask', async () => {
  await openApp(card(FIRMA_A));
  await onCard(FIRMA_A);
  await choose(row(await openMenu(), FIRMA_B));
  await onCard(FIRMA_B);
  expect(screen.queryByRole('dialog', { name: T.unsaved })).toBeNull();
});

test('К8: in the menu the arrows move between the search field and the rows, and Esc closes it and gives the focus back to the button', async () => {
  rememberCompany(USER_ID, FIRMA_A.companyId);
  await openApp(card(FIRMA_B));
  await onCard(FIRMA_B);
  const box = await openMenu();
  const field = within(box).getByRole('searchbox', { name: T.search });
  await waitFor(() => expect(document.activeElement).toBe(field), WAIT);
  await waitFor(() => expect(namesIn(group(box, T.recent))).toEqual([FIRMA_B.companyName, FIRMA_A.companyName]), WAIT);

  fireEvent.keyDown(field, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(allFirmsRow(box));
  fireEvent.keyDown(document.activeElement ?? box, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(row(box, FIRMA_B));
  fireEvent.keyDown(document.activeElement ?? box, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(row(box, FIRMA_A));
  fireEvent.keyDown(document.activeElement ?? box, { key: 'ArrowUp' });
  expect(document.activeElement).toBe(row(box, FIRMA_B));
  fireEvent.keyDown(document.activeElement ?? box, { key: 'ArrowUp' });
  fireEvent.keyDown(document.activeElement ?? box, { key: 'ArrowUp' });
  expect(document.activeElement).toBe(field);

  await act(async () => {
    fireEvent.keyDown(field, { key: 'Escape' });
  });
  await waitFor(() => expect(menuSearchFields()).toHaveLength(0), WAIT);
  expect(document.activeElement).toBe(switcher());
  expect(switcher().getAttribute('aria-expanded')).toBe('false');
});

test('К8: Esc in the search field with a text first empties it and keeps the menu open; the next Esc closes it', async () => {
  await openApp(card(FIRMA_A));
  await onCard(FIRMA_A);
  const box = await openMenu();
  await search('фирма б');
  const field = within(box).getByRole('searchbox', { name: T.search });
  await act(async () => {
    fireEvent.keyDown(field, { key: 'Escape' });
  });
  expect(field).toHaveProperty('value', '');
  expect(menuSearchFields()[0]).toBe(field);
  await act(async () => {
    fireEvent.keyDown(field, { key: 'Escape' });
  });
  await waitFor(() => expect(menuSearchFields()).toHaveLength(0), WAIT);
  expect(document.activeElement).toBe(switcher());
});

test('К9: a firm the user can no longer see (removed from the workspace, or of another one) is not among the last opened, though the browser still keeps it', async () => {
  rememberCompany(USER_ID, FOREIGN.companyId);
  rememberCompany(USER_ID, FIRMA_A.companyId);
  await openApp('/');
  await switcherReads(T.allFirms);
  const box = await openMenu();
  expect(namesIn(group(box, T.recent))).toEqual([FIRMA_A.companyName]);
  expect(within(box).queryByText(FOREIGN.companyName)).toBeNull();
});

test('К9: a colleague removed from the workspace sees none of its firms in the menu', async () => {
  rememberCompany(USER_ID, FIRMA_A.companyId);
  rememberCompany(USER_ID, FIRMA_B.companyId);
  state.companies = [];
  await openApp('/workspace');
  await switcherReads(T.allFirms);
  const box = await openMenu();
  await within(box).findByText(T.noFirms, {}, WAIT);
  for (const f of ALL) expect(within(box).queryByText(f.companyName)).toBeNull();
});

test('К10: a search with no match says „Няма фирми по търсенето“; a workspace with no firms says „Още нямаш фирми“', async () => {
  await openApp(card(FIRMA_A));
  await onCard(FIRMA_A);
  const box = await openMenu();
  await search(FOREIGN.eik);
  await within(box).findByText(T.noMatch, {}, WAIT);
  expect(within(box).queryByRole('list', { name: T.firms })).toBeNull();

  state.companies = [];
  await openApp('/workspace');
  await switcherReads(T.allFirms);
  const empty = await openMenu();
  await within(empty).findByText(T.noFirms, {}, WAIT);
  expect(allFirmsRow(empty)).toBeTruthy();
});

test('К12: the search field „Търси фирма или ЕИК“ is on top, the first row is „Всички фирми“ with „Таблото и сроковете“, then „Последно отворени“ and the other firms', async () => {
  await openApp(card(FIRMA_A));
  await onCard(FIRMA_A);
  const box = await openMenu();
  const field = within(box).getByRole('searchbox', { name: T.search });
  expect(field.getAttribute('placeholder')).toBe(T.search);
  const all = allFirmsRow(box);
  expect(all.textContent).toContain(T.allFirmsHint);
  const recent = group(box, T.recent);
  const firms = group(box, T.firms);
  expect(before(field, all)).toBe(true);
  expect(before(all, recent)).toBe(true);
  expect(before(recent, firms)).toBe(true);
  // Nothing of the panel comes before the search field.
  expect(within(box).getAllByRole('button')[0]).toBe(all);
});

test('К13: under the name of a firm is its ЕИК: „ЕИК 203456783“', async () => {
  await openApp('/');
  await switcherReads(T.allFirms);
  const box = await openMenu();
  for (const f of ALL) expect(row(box, f).textContent).toContain(T.eik(f.eik));
});

test('INV-88 К27: under the name of each firm, after its ЕИК, is „ · {state}“ in the words of the dashboard', async () => {
  await openApp('/');
  await switcherReads(T.allFirms);
  const box = await openMenu();
  expect(row(box, FIRMA_A).textContent).toContain(`${T.eik(FIRMA_A.eik)} · спешно`);
  expect(row(box, FIRMA_B).textContent).toContain(`${T.eik(FIRMA_B.eik)} · има работа`);
  for (const f of [FIRMA_V, FIRMA_G, FIRMA_D, FIRMA_E]) expect(row(box, f).textContent).toContain(`${T.eik(f.eik)} · наред`);
});

test('INV-88 К13, INV-90 К2: with more than 100 firms (pages of 100) the menu has every one of them, the 101st too', async () => {
  const many = Array.from({ length: 105 }, (_, i) => ({
    companyId: `0193e5a2-7b3c-7d4e-8f50-6a7b8c9e${String(i).padStart(4, '0')}`,
    companyName: `Фирма ${String(i + 1).padStart(3, '0')} ЕООД`,
    eik: String(999100000 + i),
    role: 'accountant' as const,
  }));
  server.use(
    http.get(`${API_URL}/api/v1/workspaces/:workspaceId/dashboard`, ({ request }) => {
      const cursor = Number(new URL(request.url).searchParams.get('cursor') ?? '0');
      const page = dashboardOf(many);
      return HttpResponse.json({
        ...page,
        companies: { items: many.slice(cursor, cursor + 100).map((c) => ({ ...c, state: 'green', nextAction: null })), nextCursor: cursor === 0 ? '100' : null },
      });
    }),
  );
  try {
    await openApp('/');
    await switcherReads(T.allFirms);
    const box = await openMenu();
    await waitFor(() => expect(within(box).getByRole('button', { name: /Фирма 105 ЕООД/ })).toBeTruthy(), WAIT);
  } finally {
    server.resetHandlers(); // the tests after this one answer with the firms of `state`
  }
});

test('К14, К15: on every screen after the login the top starts with the logo (the mark and „Invoicely“, a link to /) and right after it the pill of the switcher', async () => {
  for (const path of ['/', '/workspace', '/workspace/team', '/companies/new', card(FIRMA_A), `${card(FIRMA_A)}/periods`]) {
    await openApp(path);
    await waitFor(() => expect(switcher()).toBeTruthy(), WAIT); // on a firm it comes with the name (К1)
    const [logo, next] = [...banner().querySelectorAll<HTMLElement>('a, button')];
    expect(logo?.tagName, path).toBe('A');
    expect(logo?.textContent, path).toBe(T.product);
    expect(logo?.getAttribute('href'), path).toBe('/');
    expect(logo?.querySelectorAll('[aria-hidden="true"] > span'), path).toHaveLength(2); // the two squares of the mark
    expect(next, path).toBe(switcher());
  }
});

test('К15: in a firm the pill shows the coloured square, the name and the arrow down; on the dashboard „Всички фирми“ without the square; a click on the logo goes to /', async () => {
  await openApp(card(FIRMA_A));
  const pill = await switcherReads(FIRMA_A.companyName);
  expect(pill.querySelector('[data-slot="firm-dot"]')).not.toBeNull();
  expect(pill.querySelector('svg')).not.toBeNull();

  const logo = within(banner()).getByRole('link', { name: T.product });
  await choose(logo);
  await waitFor(() => expect(window.location.pathname).toBe('/'), WAIT);
  const all = await switcherReads(T.allFirms);
  expect(all.querySelector('[data-slot="firm-dot"]')).toBeNull();
});

test('К16: the menu is not a modal dialog (the page behind stays), with „Последно отворени“ and „Фирми“; each firm has its square, the same as in the pill; the current firm is marked', async () => {
  rememberCompany(USER_ID, FIRMA_B.companyId);
  await openApp(card(FIRMA_A));
  await onCard(FIRMA_A);
  const box = await openMenu();
  expect(box.getAttribute('aria-modal')).not.toBe('true');
  expect(screen.getByRole('main').closest('[aria-hidden="true"]')).toBeNull();
  expect(cardLineOf(FIRMA_A)).toBeTruthy(); // the card of Фирма А stays behind the menu (INV-217 К1: its name under the title)
  expect(group(box, T.recent)).toBeTruthy();
  expect(group(box, T.firms)).toBeTruthy();

  const pillDot = switcher().querySelector('[data-slot="firm-dot"]');
  const rowDot = row(box, FIRMA_A).querySelector('[data-slot="firm-dot"]');
  expect(rowDot?.className).toBe(pillDot?.className);
  for (const f of ALL) expect(row(box, f).querySelector('[data-slot="firm-dot"]')).not.toBeNull();

  expect(row(box, FIRMA_A).getAttribute('aria-current')).toBe('true');
  expect(row(box, FIRMA_B).getAttribute('aria-current')).toBeNull();
  expect(allFirmsRow(box).getAttribute('aria-current')).toBeNull();
});

test('К16: on the dashboard „Всички фирми“ is the marked row; on „Кантора“ no row is marked', async () => {
  await openApp('/');
  await switcherReads(T.allFirms);
  const box = await openMenu();
  expect(allFirmsRow(box).getAttribute('aria-current')).toBe('true');
  for (const f of ALL) expect(row(box, f).getAttribute('aria-current')).toBeNull();

  await openApp('/workspace');
  await switcherReads(T.allFirms);
  const other = await openMenu();
  expect(allFirmsRow(other).getAttribute('aria-current')).toBeNull();
  for (const f of ALL) expect(row(other, f).getAttribute('aria-current')).toBeNull();
});

test('К17: the choice of a firm or of „Всички фирми“ closes the panel', async () => {
  await openApp(card(FIRMA_A));
  await onCard(FIRMA_A);
  await choose(row(await openMenu(), FIRMA_B));
  await waitFor(() => expect(menuSearchFields()).toHaveLength(0), WAIT);
  expect(switcher().getAttribute('aria-expanded')).toBe('false');

  await choose(allFirmsRow(await openMenu()));
  await waitFor(() => expect(menuSearchFields()).toHaveLength(0), WAIT);
  expect(switcher().getAttribute('aria-expanded')).toBe('false');
});

test('К17: a new opening of the menu starts with an empty search', async () => {
  await openApp(card(FIRMA_A));
  await onCard(FIRMA_A);
  await openMenu();
  await search('фирма б');
  await choose(row(menu(), FIRMA_B));
  await onCard(FIRMA_B);
  const box = await openMenu();
  expect(within(box).getByRole('searchbox', { name: T.search })).toHaveProperty('value', '');
  await waitFor(() => expect(within(box).queryByText(FIRMA_V.companyName)).not.toBeNull(), WAIT);
});
