// @vitest-environment jsdom
// INV-109: the frame of the app after login with the menu of a company, the whole app (App) in jsdom with the api
// answered by MSW: К10 (the menu between the switcher and the avatar), К18 (back to the dashboard), К20 (nothing else in
// the top part; no menu outside a company), К21 („Кантора: {име}“ in the menu of the avatar) and К23 (where a company
// opens from the switcher). The menu alone is in apps/web/src/components/company-nav.test.tsx; the widths, the
// places on the screen and axe (К12, К19, К20, К22) in a real browser in e2e/scenarios/inv109-menyu.spec.ts. The part
// of К23 about the list of the dashboard is INV-88 К26.
//
// Contract this test assumes: the api is not changed (GET /me, the dashboard, the routes of the screens of a company).
// The menu of a company is the <nav> „Меню на фирмата“ in the top bar (role "banner"); the avatar is the trigger of a
// menu (aria-haspopup="menu") whose rows are menu items.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { handlers } from '../../services/mocks/handlers';
import { dashboardOf } from '../../services/mocks/dashboard.mocks';

vi.mock('../../helpers/auth/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../helpers/auth/auth')>();
  return { ...actual, hasSession: async () => true, accessToken: async () => null, sessionEmail: async () => 'maria@kantora-test.test' };
});

// An address nobody really reaches: MSW answers it.
const API_URL = 'https://api-probe109.invoicely-test.example.bg';

const WORKSPACE_ID = '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d9001';
const USER_ID = '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d9002';
const ME = {
  id: USER_ID,
  email: 'maria@kantora-test.test',
  fullName: 'Мария Тестова',
  workspaces: [{ id: WORKSPACE_ID, name: 'Тестова кантора', role: 'workspace_owner' }],
};

// Made-up firms with ЕИК of a valid check digit (e2e/support/companies.ts).
const FIRMA_A = { companyId: '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d9101', companyName: 'Фирма А ЕООД', eik: '203456783', role: 'accountant' as const };
const FIRMA_B = { companyId: '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d9102', companyName: 'Фирма Б ООД', eik: '204561239', role: 'accountant' as const };
const FIRMS = [FIRMA_A, FIRMA_B];

// The texts of the task, exactly as written there.
const T = {
  nav: 'Меню на фирмата',
  dashboard: 'Табло', // К10, К18
  tasks: 'Задачи', // К10, К23
  more: 'Още', // К10
  product: 'Invoicely', // К18
  workspace: 'Кантора: Тестова кантора', // К21
  logout: 'Изход', // К21
  search: 'Търси фирма или ЕИК', // the switcher (INV-90)
};

const WAIT = { timeout: 5_000 };
vi.setConfig({ testTimeout: 30_000 });

function companyOf(f: (typeof FIRMS)[number]) {
  return {
    id: f.companyId, workspaceId: WORKSPACE_ID, eik: f.eik, name: f.companyName, vatNumber: null, vatRegisteredFrom: null,
    street: null, streetNo: null, city: null, postalCode: null, region: null, country: 'BG', phone: null, email: null,
    startDate: '2026-11-01', registeredOn: null, startDateLocked: false, version: 1, role: f.role,
    updatedAt: '2026-11-30T08:00:00Z', updatedBy: { id: USER_ID, fullName: ME.fullName },
  };
}

const server = setupServer(
  http.get(`${API_URL}/api/v1/me`, () => HttpResponse.json(ME)),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId`, () =>
    HttpResponse.json({ id: WORKSPACE_ID, name: 'Тестова кантора', role: 'workspace_owner', version: 1 }),
  ),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/dashboard`, ({ request }) => {
    const q = (new URL(request.url).searchParams.get('q') ?? '').trim().toLocaleLowerCase('bg');
    const items = FIRMS.filter((f) => q === '' || f.companyName.toLocaleLowerCase('bg').includes(q) || f.eik.includes(q));
    return HttpResponse.json(dashboardOf(items)); // the answer of INV-88 (counts, „Днес“, the days, the firms)
  }),
  http.get(`${API_URL}/api/v1/companies/:companyId`, ({ params }) => {
    const f = FIRMS.find((c) => c.companyId === params['companyId']);
    return f === undefined
      ? HttpResponse.json({ error: { code: 'FORBIDDEN', message: 'Нямаш достъп до тази фирма' } }, { status: 403 })
      : HttpResponse.json(companyOf(f));
  }),
  http.get(`${API_URL}/api/v1/companies/:companyId/findings`, () => HttpResponse.json({ items: [], nextCursor: null })),
  ...handlers,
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
  await screen.findByRole('banner', {}, WAIT);
}

const card = (f: typeof FIRMA_A) => `/c/${f.companyId}`;
const banner = () => screen.getByRole('banner');
const companyNav = () => within(banner()).queryByRole('navigation', { name: T.nav });
const avatar = () => {
  const el = banner().querySelector<HTMLElement>('[aria-haspopup="menu"]');
  if (el === null) throw new Error('no avatar menu in the top bar');
  return el;
};
const switcher = async () => {
  await waitFor(() => expect(banner().querySelector('button[aria-haspopup="dialog"]')).not.toBeNull(), WAIT);
  const el = banner().querySelector<HTMLElement>('button[aria-haspopup="dialog"]');
  if (el === null) throw new Error('no switcher in the top bar');
  return el;
};
const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

async function openAvatarMenu(): Promise<HTMLElement> {
  fireEvent.keyDown(avatar(), { key: 'ArrowDown' }); // opens the menu of Radix (Enter toggles it)
  return screen.findByRole('menu', {}, WAIT);
}

async function chooseInSwitcher(name: string): Promise<void> {
  await act(async () => {
    fireEvent.click(await switcher());
  });
  // „Табло“ has its own field with the same name (INV-88 К11), so the field of the switcher is the one in its panel.
  const panel = await waitFor(() => {
    const found = screen.getAllByRole('searchbox', { name: T.search }).map((f) => f.closest<HTMLElement>('[role="dialog"]')).find((d) => d !== null);
    if (found === undefined || found === null) throw new Error('the switcher has no panel');
    return found;
  }, WAIT);
  const row = await within(panel).findByRole('button', { name: new RegExp(name) }, WAIT);
  await act(async () => {
    fireEvent.click(row);
  });
}

test('К10: on /c/{companyId} the menu of the company stands in the top part between the switcher and the avatar', async () => {
  await openApp(card(FIRMA_A));
  const nav = await waitFor(() => {
    const found = companyNav();
    if (found === null) throw new Error('no menu of the company');
    return found;
  }, WAIT);
  expect(before(await switcher(), nav)).toBe(true);
  expect(before(nav, avatar())).toBe(true);
  expect(within(nav).getByRole('button', { name: T.more }).getAttribute('aria-current')).toBe('page');
  // К14 and More-oshte.png: under the title of the panel the name of the firm.
  await act(async () => {
    fireEvent.click(within(nav).getByRole('button', { name: T.more }));
  });
  const panel = await screen.findByRole('dialog', { name: T.more }, WAIT);
  await within(panel).findByText(FIRMA_A.companyName, {}, WAIT);
});

test('К18: „Табло“ in the menu of the company goes to /', async () => {
  await openApp(`${card(FIRMA_A)}/tasks`);
  const nav = await waitFor(() => {
    const found = companyNav();
    if (found === null) throw new Error('no menu of the company');
    return found;
  }, WAIT);
  await act(async () => {
    fireEvent.click(within(nav).getByRole('link', { name: T.dashboard }));
  });
  await waitFor(() => expect(window.location.pathname).toBe('/'), WAIT);
});

test('К18: „Invoicely“ on the top left leads to / from every screen after login', async () => {
  for (const path of ['/', '/workspace', '/workspace/team', '/companies/new', card(FIRMA_A), `${card(FIRMA_A)}/tasks`, `${card(FIRMA_A)}/numbering`]) {
    await openApp(path);
    expect(within(banner()).getByRole('link', { name: T.product }).getAttribute('href'), path).toBe('/');
  }
  await act(async () => {
    fireEvent.click(within(banner()).getByRole('link', { name: T.product }));
  });
  await waitFor(() => expect(window.location.pathname).toBe('/'), WAIT);
});

test('К20: the top part of a company holds only the logo, the switcher, the menu and the avatar: no „?“, bell or button for the theme', async () => {
  await openApp(`${card(FIRMA_A)}/tasks`);
  await switcher();
  await waitFor(() => expect(companyNav()).not.toBeNull(), WAIT);
  const nav = companyNav();
  const outside = [...banner().querySelectorAll<HTMLElement>('a[href], button, input, select, textarea')].filter(
    (el) => nav === null || !nav.contains(el),
  );
  expect(outside.map((el) => (el.getAttribute('aria-haspopup') ?? el.textContent ?? '').trim())).toEqual([T.product, 'dialog', 'menu']);
});

test('К20: on the dashboard and on „Кантора“ there is no menu of a company: the logo, the switcher with „Всички фирми“ and the avatar', async () => {
  for (const path of ['/', '/workspace']) {
    await openApp(path);
    await waitFor(async () => expect((await switcher()).textContent).toBe('Всички фирми'), WAIT);
    expect(companyNav(), path).toBeNull();
    expect(avatar()).toBeTruthy();
  }
});

test('К21: the menu of the avatar shows my name, under it my email, „Кантора: {име}“ and „Изход“; the pill „Кантора: …“ is not in the top part', async () => {
  await openApp('/');
  const menu = await openAvatarMenu();
  await within(menu).findByText(ME.email, {}, WAIT);
  const workspaceRow = await within(menu).findByRole('menuitem', { name: T.workspace }, WAIT);
  const texts = [ME.fullName, ME.email, T.workspace, T.logout].map((text) => within(menu).getByText(text));
  for (let i = 1; i < texts.length; i += 1) expect(before(texts[i - 1] as Node, texts[i] as Node)).toBe(true);
  expect(within(menu).getByRole('menuitem', { name: T.logout })).toBeTruthy();
  expect(squash(banner().textContent)).not.toContain('Кантора:');
  expect(workspaceRow.getAttribute('href')).toBe('/workspace');
  await act(async () => {
    fireEvent.click(workspaceRow);
  });
  await waitFor(() => expect(window.location.pathname).toBe('/workspace'), WAIT);
});

test('К23: chosen in the switcher on the dashboard, a company opens on „Задачи“ (/c/{companyId}/tasks) with „Задачи“ current', async () => {
  await openApp('/');
  await chooseInSwitcher(FIRMA_A.companyName);
  await waitFor(() => expect(window.location.pathname).toBe(`${card(FIRMA_A)}/tasks`), WAIT);
  await waitFor(() => expect(within(companyNav() ?? banner()).getByRole('link', { name: T.tasks }).getAttribute('aria-current')).toBe('page'), WAIT);
});

test('К23: chosen in the switcher on „Кантора“ and on „Добави фирма“, a company opens on „Задачи“ too', async () => {
  for (const path of ['/workspace', '/companies/new']) {
    await openApp(path);
    await chooseInSwitcher(FIRMA_B.companyName);
    await waitFor(() => expect(window.location.pathname, path).toBe(`${card(FIRMA_B)}/tasks`), WAIT);
  }
});

test('К23 (INV-90 К3): from „Данни на фирмата“ of Фирма А ЕООД the switch leads to „Данни на фирмата“ of Фирма Б ООД', async () => {
  await openApp(card(FIRMA_A));
  await screen.findByRole('heading', { level: 1, name: 'Данни на фирмата' }, WAIT); // the card (INV-217 К1)
  await within(screen.getByRole('main')).findByText(new RegExp(FIRMA_A.companyName), {}, WAIT);
  await chooseInSwitcher(FIRMA_B.companyName);
  await waitFor(() => expect(window.location.pathname).toBe(card(FIRMA_B)), WAIT);
});
