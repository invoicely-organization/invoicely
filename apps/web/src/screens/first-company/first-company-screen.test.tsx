// @vitest-environment jsdom
// INV-211 "Вход и първи вход: „Създай профил“ и „Добави първата си фирма“": К3–К7 and К11 on the screens after the
// login, the whole app (App) rendered in jsdom at "/" with the api answered by MSW. The login itself, the real Auth and
// the look in a real browser (К9, the places of К10 and К11) are in e2e/scenarios/inv211-parvi-vhod.spec.ts; К1, К2 and
// К10 of the login and the registration are in apps/web/src/app/create-profile.test.tsx.
//
// The data is the one of S-02 and S-03: Мария Тестова, her workspace "Мария Тестова" (the name of the registration),
// Фирма Г ЕООД from VIES. The api is not changed: GET /me (with fullName), the dashboard of the workspace, the lookup by
// ЕИК and the POST of INV-82.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { dashboardOf } from '../../services/mocks/dashboard.mocks';
import { setupServer } from 'msw/node';
import { toast as sonnerToast } from 'sonner';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';

vi.mock('../../helpers/auth/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../helpers/auth/auth')>();
  return { ...actual, hasSession: async () => true, accessToken: async () => null, sessionEmail: async () => 'maria@kantora-test.test' };
});

// An address nobody really reaches: MSW answers it.
const API_URL = 'https://api-probe211.invoicely-test.example.bg';

const WORKSPACE_ID = '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d0b02';
const NEW_ID = '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d0b10';
const ME = {
  id: '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d0b01',
  email: 'maria@kantora-test.test',
  fullName: 'Мария Тестова',
  workspaces: [{ id: WORKSPACE_ID, name: 'Мария Тестова', role: 'workspace_owner' }],
};
const EIK_FIRMA_G = '204567893'; // made up, with a valid check digit (e2e/support/companies.ts)
const FIRMA_A = { companyId: '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d0b11', companyName: 'Фирма А ЕООД', eik: '203456783', role: 'accountant' as const };

// Texts of the task, exactly as written there.
const T = {
  firstTitle: 'Добави първата си фирма', // К3, К11
  lead: 'Въведи ЕИК. Името и адресът идват от VIES.', // К11
  eik: 'ЕИК', // К3
  find: 'Намери', // К3, К4
  toDashboard: 'Към таблото', // К3, К5, К11
  workspace: 'Кантора: Мария Тестова', // К3
  noCompanies: 'Още нямаш фирми', // К5
  addCompany: 'Добави фирма', // К5
  found: 'Намерихме фирмата във VIES.', // INV-210 К3, the step "Данни" of К4
  save: 'Запиши', // К4
  added: 'Фирма Г ЕООД е добавена.', // К4 (INV-210 К6)
  dashboardTitle: 'Табло', // К6: the dashboard "както досега" (its title is „Табло“ since INV-88 К18)
  name: 'Мария Тестова', // К7
  email: 'maria@kantora-test.test', // К7
  logout: 'Изход', // К7
  account: 'Профил', // the avatar (INV-100 К2)
};

const WAIT = { timeout: 5_000 };
vi.setConfig({ testTimeout: 30_000 });

const state = {
  companies: [] as (typeof FIRMA_A)[],
  posts: [] as Record<string, unknown>[],
};

const server = setupServer(
  http.get(`${API_URL}/api/v1/me`, () => HttpResponse.json(ME)),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/dashboard`, () =>
    HttpResponse.json(dashboardOf(state.companies)),
  ),
  // INV-87: "/" also reads the requests to move a company into the workspace; there are none here.
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/transfers`, () => HttpResponse.json({ items: [], nextCursor: null })),
  http.get(`${API_URL}/api/v1/registry/eik/:eik`, ({ params }) => {
    const eik = String(params['eik']);
    return HttpResponse.json({ eik, valid: true, vatNumber: `BG${eik}`, vies: { status: 'found', name: 'Фирма Г ЕООД', address: 'ул. Тестова 1, 1000 София' } });
  }),
  http.post(`${API_URL}/api/v1/workspaces/:workspaceId/companies`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    state.posts.push(body);
    const created = {
      id: NEW_ID, workspaceId: WORKSPACE_ID, vatNumber: null, vatRegisteredFrom: null, street: null, streetNo: null, city: null,
      postalCode: null, region: null, country: 'BG', phone: null, email: null, ...body, version: 1, role: 'workspace_owner',
      updatedAt: '2026-12-01T08:00:00Z', updatedBy: { id: ME.id, fullName: ME.fullName },
    };
    state.companies = [{ companyId: NEW_ID, companyName: String(body['name']), eik: String(body['eik']), role: 'accountant' }];
    return HttpResponse.json(created, { status: 201 });
  }),
  http.get(`${API_URL}/api/v1/companies/:companyId`, () => new HttpResponse(null, { status: 404 })),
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
  state.companies = [];
  state.posts = [];
  // A new session: nothing of the one before it (К5: "в същата сесия").
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  server.resetHandlers();
  cleanup();
  sonnerToast.dismiss();
});

// A fresh app at an address, as after opening the address in the browser: new modules (router, cache), the same
// storage of the browser.
async function openApp(path = '/'): Promise<void> {
  cleanup();
  window.history.replaceState(null, '', path);
  vi.resetModules();
  const { App } = await import('../../app/app');
  const app: ReactElement = <App />;
  render(app);
}

async function firstScreen(): Promise<HTMLElement> {
  return screen.findByRole('heading', { level: 1, name: T.firstTitle }, WAIT);
}

const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

// The orange buttons and links of the page: the main action has the colour of the token `primary` (components/button).
function orange(): string[] {
  return [...document.querySelectorAll<HTMLElement>('main button, main a')]
    .filter((el) => el.className.split(/\s+/).includes('bg-primary'))
    .map((el) => squash(el.textContent));
}

// The nearest element that holds both.
function commonAncestor(a: HTMLElement, b: HTMLElement): HTMLElement {
  for (let n: HTMLElement | null = a; n !== null; n = n.parentElement) if (n.contains(b)) return n;
  return document.body;
}

async function openAvatarMenu(): Promise<HTMLElement> {
  const trigger = await screen.findByRole('button', { name: T.account }, WAIT);
  fireEvent.keyDown(trigger, { key: 'ArrowDown' }); // opens the menu of Radix (Enter toggles it)
  return screen.findByRole('menu', undefined, WAIT);
}

test('К3: a workspace without companies opens on "Добави първата си фирма" with "ЕИК", "Намери" and "Към таблото", and the menu of the avatar says "Кантора: Мария Тестова" (INV-109 К21)', async () => {
  await openApp('/');
  await firstScreen();
  expect(screen.getByRole('textbox', { name: T.eik })).toBeTruthy();
  expect(screen.getByRole('button', { name: T.find })).toBeTruthy();
  expect(screen.getByRole('link', { name: T.toDashboard })).toBeTruthy();
  // INV-109 К21, К24: „Кантора: Мария Тестова“ is in the menu of the avatar, no longer a pill of the top bar.
  expect(squash(screen.getByRole('banner').textContent)).not.toContain(T.workspace);
  const menu = await openAvatarMenu();
  await within(menu).findByRole('menuitem', { name: T.workspace }, WAIT);
  fireEvent.keyDown(menu, { key: 'Escape' });
  expect(screen.queryByText(T.noCompanies)).toBeNull(); // "вместо празното табло"
  expect(window.location.pathname).toBe('/');
});

test('К4: "Намери" with an ЕИК leads to the step "Данни" of INV-210, and after "Запиши" the company is added', async () => {
  await openApp('/');
  await firstScreen();
  fireEvent.change(screen.getByRole('textbox', { name: T.eik }), { target: { value: EIK_FIRMA_G } });
  fireEvent.click(screen.getByRole('button', { name: T.find }));
  await screen.findByText(T.found, undefined, WAIT); // the step "Данни" of INV-210
  expect((screen.getByRole('textbox', { name: 'Име' }) as HTMLInputElement).value).toBe('Фирма Г ЕООД');
  fireEvent.click(screen.getByRole('button', { name: T.save }));
  await screen.findByText(T.added, undefined, WAIT);
  expect(state.posts).toHaveLength(1);
  expect(state.posts[0]).toMatchObject({ eik: EIK_FIRMA_G, name: 'Фирма Г ЕООД' });
  await waitFor(() => expect(window.location.pathname).toBe(`/c/${NEW_ID}`), WAIT); // INV-210 К7: the card
});

test('К5: "Към таблото" shows the dashboard with "Още нямаш фирми" and "Добави фирма"', async () => {
  await openApp('/');
  await firstScreen();
  fireEvent.click(screen.getByRole('link', { name: T.toDashboard }));
  await screen.findByText(T.noCompanies, undefined, WAIT);
  expect(screen.getByRole('link', { name: T.addCompany })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: T.firstTitle })).toBeNull();
  expect(window.location.pathname).toBe('/');
});

test('К5: after "Към таблото" opening "/" again in the same session shows the dashboard, not the first screen', async () => {
  await openApp('/');
  await firstScreen();
  fireEvent.click(screen.getByRole('link', { name: T.toDashboard }));
  await screen.findByText(T.noCompanies, undefined, WAIT);
  await openApp('/'); // the address opened again: a new load of the app, the same session
  await screen.findByText(T.noCompanies, undefined, WAIT);
  expect(screen.queryByRole('heading', { name: T.firstTitle })).toBeNull();
});

test('К5: the choice holds until "Изход": after "Изход" the next login into the workspace without companies shows the first screen again', async () => {
  await openApp('/');
  await firstScreen();
  fireEvent.click(screen.getByRole('link', { name: T.toDashboard }));
  await screen.findByText(T.noCompanies, undefined, WAIT);
  const menu = await openAvatarMenu();
  fireEvent.click(within(menu).getByRole('menuitem', { name: T.logout }));
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull(), WAIT); // "Изход" is done
  await openApp('/'); // the next login (the session is answered by the mock of helpers/auth)
  await firstScreen();
});

test('К6: a workspace with at least one company opens on the dashboard, as before; the first screen is not there', async () => {
  state.companies = [FIRMA_A];
  await openApp('/');
  await screen.findByRole('heading', { level: 1, name: T.dashboardTitle }, WAIT);
  await screen.findByText(FIRMA_A.companyName, undefined, WAIT);
  expect(screen.queryByRole('heading', { name: T.firstTitle })).toBeNull();
  expect(screen.queryByRole('link', { name: T.toDashboard })).toBeNull();
});

test('К7: the menu of the avatar shows my name "Мария Тестова", under it my email, and "Изход"', async () => {
  await openApp('/');
  await firstScreen();
  const menu = await openAvatarMenu();
  const name = await within(menu).findByText(T.name, undefined, WAIT);
  const email = await within(menu).findByText(T.email, undefined, WAIT);
  const logout = within(menu).getByRole('menuitem', { name: T.logout });
  expect(name.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // the email under the name
  expect(email.compareDocumentPosition(logout) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // "Изход" last
});

test('К11: "Добави първата си фирма" is a page in the frame after the login: the title, under it the muted line, "Към таблото" with the title, and "Намери" is the only orange button', async () => {
  await openApp('/');
  const title = await firstScreen();
  expect(title.closest('main')).not.toBeNull(); // in the frame after the login (the top bar is the banner)
  expect(screen.getByRole('banner')).toBeTruthy();
  const lead = screen.getByText(T.lead);
  expect(title.compareDocumentPosition(lead) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // under the title
  expect(lead.className.split(/\s+/)).toContain('text-muted-foreground'); // a muted line
  const link = screen.getByRole('link', { name: T.toDashboard });
  const field = screen.getByRole('textbox', { name: T.eik });
  // "вдясно на заглавието": in the header of the page with the title, before the card with the form (the place on the
  // screen is measured in the browser, e2e/scenarios/inv211-parvi-vhod.spec.ts).
  expect(link.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(commonAncestor(title, link).contains(field)).toBe(false);
  expect(orange()).toEqual([T.find]); // "Единственият оранжев бутон е „Намери“"
  expect(screen.queryByRole('dialog')).toBeNull(); // a page, not a dialog
});
