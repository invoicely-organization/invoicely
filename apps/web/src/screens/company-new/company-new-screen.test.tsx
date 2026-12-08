// @vitest-environment jsdom
// INV-210 "Добавяне на фирма: стъпка „ЕИК → Намери“ по прототипа": К1–К8 and К12–К14 on the screen, the whole app (App)
// rendered in jsdom at /companies/new with the api answered by MSW. К9 and К10 are the scenarios S-03 and S-04, К11 (the
// keyboard, axe, 375 px) and the look of the toast of К14 are in e2e/scenarios/inv210-dobavyam-firma.spec.ts.
//
// The data is the one of S-03 and S-04: VIES gives Фирма Г ЕООД, has no data for Фирма Д and does not answer for Фирма Е.
// The api of INV-82 is not changed: GET /registry/eik/{eik} and POST /workspaces/{workspaceId}/companies.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { dashboardOf } from '../../services/mocks/dashboard.mocks';
import { setupServer } from 'msw/node';
import { toast as sonnerToast } from 'sonner';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../helpers/auth/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../helpers/auth/auth')>();
  return { ...actual, hasSession: async () => true, accessToken: async () => null, sessionEmail: async () => 'maria@kantora-a.test' };
});

// An address nobody really reaches: MSW answers it.
const API_URL = 'https://api-probe210.invoicely-test.example.bg';

const WORKSPACE_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0a02';
const NEW_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0a10';
const EXISTING_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0a11';
const ME = {
  id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0a01',
  email: 'maria@kantora-a.test',
  fullName: 'Мария Тестова',
  workspaces: [{ id: WORKSPACE_ID, name: 'Кантора А', role: 'workspace_owner' }],
};

// Made-up ЕИК with a valid check digit, the ones of e2e/support/companies.ts.
const EIK = { invalid: '175074753', firmaA: '203456783', firmaG: '204567893', firmaD: '207345613', firmaE: '208456125' };

// Texts of the task, exactly as written there.
const T = {
  back: 'Табло', // К12
  title: 'Добави фирма', // К12
  lead: 'Въведи ЕИК. Името и адресът идват от VIES.', // К12
  eik: 'ЕИК', // К1
  find: 'Намери', // К1
  invalidEik: 'Невалиден ЕИК', // К2
  found: 'Намерихме фирмата във VIES.', // К3
  vatRegistered: 'регистрирана по ЗДДС', // К3
  fromVies: 'от VIES', // К3
  otherEik: 'Друг ЕИК', // К4
  viesNoData: 'Няма данни във VIES, въведи ги на ръка', // К5
  viesDown: 'VIES не отговаря, въведи данните на ръка', // К5
  save: 'Запиши', // К6
  added: 'Фирма Г ЕООД е добавена.', // К6
  required: 'Задължително поле', // К8
  duplicate: 'Фирмата вече е в кантората', // К8
};
// The other fields of INV-82, under what was found (К3).
const DATA_FIELDS = ['Име', 'ДДС номер', 'ДДС регистрация от', 'Улица', 'Номер', 'Град', 'Пощенски код', 'Област', 'Държава', 'Телефон', 'Имейл', 'Дата на старт'];

const WAIT = { timeout: 5_000 };
// The whole app is rendered and imported anew for every test, as in the other tests of the whole app
// (first-company-screen.test.tsx, the describe blocks of numbering and registration): 30 s per test, not vitest's 5 s,
// which a busy machine runs past while it imports the app (INV-90: the top bar holds the switcher of the firm now).
vi.setConfig({ testTimeout: 30_000 });

const state = { lookups: [] as string[], posts: [] as Record<string, unknown>[], duplicate: false };

function company(body: Record<string, unknown>) {
  return {
    id: NEW_ID, workspaceId: WORKSPACE_ID, vatNumber: null, vatRegisteredFrom: null, street: null, streetNo: null, city: null,
    postalCode: null, region: null, country: 'BG', phone: null, email: null, ...body, version: 1, role: 'workspace_owner',
    updatedAt: '2026-12-01T08:00:00Z', updatedBy: { id: ME.id, fullName: ME.fullName },
  };
}

let created: ReturnType<typeof company> | null = null;

const server = setupServer(
  http.get(`${API_URL}/api/v1/me`, () => HttpResponse.json(ME)),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/dashboard`, () => HttpResponse.json(dashboardOf([]))),
  // INV-87: "/" also reads the requests to move a company into the workspace; there are none here.
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/transfers`, () => HttpResponse.json({ items: [], nextCursor: null })),
  http.get(`${API_URL}/api/v1/registry/eik/:eik`, ({ params }) => {
    const eik = String(params['eik']);
    state.lookups.push(eik);
    if (eik === EIK.invalid) return HttpResponse.json({ eik, valid: false, vatNumber: null, vies: null });
    if (eik === EIK.firmaG) {
      return HttpResponse.json({ eik, valid: true, vatNumber: `BG${eik}`, vies: { status: 'found', name: 'Фирма Г ЕООД', address: 'ул. Тестова 1, 1000 София' } });
    }
    if (eik === EIK.firmaE) return HttpResponse.json({ eik, valid: true, vatNumber: `BG${eik}`, vies: { status: 'unavailable' } });
    return HttpResponse.json({ eik, valid: true, vatNumber: `BG${eik}`, vies: { status: 'not_found' } });
  }),
  http.post(`${API_URL}/api/v1/workspaces/:workspaceId/companies`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    state.posts.push(body);
    if (state.duplicate) {
      return HttpResponse.json(
        { error: { code: 'CONFLICT', message: 'Фирмата вече е в кантората', details: { companyId: EXISTING_ID } } },
        { status: 409 },
      );
    }
    created = company(body);
    return HttpResponse.json(created, { status: 201 });
  }),
  http.get(`${API_URL}/api/v1/companies/:companyId`, () => (created === null ? new HttpResponse(null, { status: 404 }) : HttpResponse.json(created))),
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
  state.lookups = [];
  state.posts = [];
  state.duplicate = false;
  created = null;
});

afterEach(() => {
  server.resetHandlers();
  cleanup();
  sonnerToast.dismiss(); // sonner keeps its toasts outside the app: the next test must not see this one's message
  vi.doUnmock('../../components/company-nav-items');
});

// A fresh app at an address: new modules (router, cache). `documentsEnabled` sets the row "Документи" of the menu of the
// company (company-nav-items.ts) for this app; without it the row is as the file has it.
async function openApp(path: string, documentsEnabled?: boolean): Promise<void> {
  cleanup();
  window.history.replaceState(null, '', path);
  vi.resetModules();
  if (documentsEnabled !== undefined) {
    vi.doMock('../../fragments/company-nav/company-nav-items', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../fragments/company-nav/company-nav-items')>();
      return {
        ...actual,
        companyNavItems: actual.companyNavItems.map((item) => (item.id === 'documents' ? { ...item, enabled: documentsEnabled } : item)),
      };
    });
  }
  const { App } = await import('../../app/app');
  const app: ReactElement = <App />;
  render(app);
}

async function openAddCompany(documentsEnabled?: boolean): Promise<void> {
  await openApp('/companies/new', documentsEnabled);
  await screen.findByRole('textbox', { name: T.eik }, WAIT);
}

function box(label: string): HTMLInputElement {
  const el = screen.getByRole('textbox', { name: label });
  if (!(el instanceof HTMLInputElement)) throw new Error(`"${label}" is not an input`);
  return el;
}

function button(name: string): HTMLButtonElement {
  const el = screen.getByRole('button', { name });
  if (!(el instanceof HTMLButtonElement)) throw new Error(`"${name}" is not a button`);
  return el;
}

function type(label: string, value: string): void {
  fireEvent.change(box(label), { target: { value } });
}

// Types the ЕИК and presses "Намери"; the step "Данни" is there when the field "Име" is.
async function find(eik: string): Promise<void> {
  type(T.eik, eik);
  fireEvent.click(button(T.find));
  await screen.findByRole('textbox', { name: 'Име' }, WAIT);
}

// The value next to a label in what was found: "Фирма: Фирма Г ЕООД" is the term "Фирма" and its definition.
function foundValue(label: string): string | null {
  const term = screen.getAllByRole('term').find((el) => el.textContent === label);
  return term?.nextElementSibling?.textContent ?? null;
}

// The orange buttons of the screen: the main action has the colour of the token `primary` (components/button, `default`).
function orangeButtons(): string[] {
  return [...document.querySelectorAll<HTMLElement>('main button, main a[data-slot="button"]')]
    .filter((el) => el.className.split(/\s+/).includes('bg-primary'))
    .map((el) => el.textContent ?? '');
}

test('К1: "Добави фирма" shows only the field "ЕИК" and the button "Намери"; the name, the address and the other fields are not there yet', async () => {
  await openAddCompany();
  expect(screen.getAllByRole('textbox').map((el) => el.getAttribute('id'))).toEqual([box(T.eik).id]);
  expect(button(T.find)).toBeTruthy();
  for (const label of DATA_FIELDS) expect(screen.queryByRole('textbox', { name: label })).toBeNull();
  expect(screen.queryByRole('button', { name: T.save })).toBeNull();
});

test('К2: an ЕИК with a wrong check digit (175074753) shows "Невалиден ЕИК" under the field and "Намери" is not active', async () => {
  await openAddCompany();
  type(T.eik, EIK.invalid);
  const message = await screen.findByText(T.invalidEik, undefined, WAIT);
  expect(box(T.eik).getAttribute('aria-describedby')?.split(' ')).toContain(message.id); // under the field, tied to it
  expect(box(T.eik).compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(button(T.find).disabled).toBe(true);
  expect(screen.queryByRole('textbox', { name: 'Име' })).toBeNull();
});

test('К3: "Намери" with the ЕИК of Фирма Г shows "Намерихме фирмата във VIES." with "Фирма", "Адрес" and "ДДС: регистрирана по ЗДДС"; under them the other fields, the VAT number is BG and the ЕИК, and "от VIES" is next to the name', async () => {
  await openAddCompany();
  await find(EIK.firmaG);
  const found = screen.getByText(T.found);
  expect(foundValue('Фирма')).toBe('Фирма Г ЕООД');
  expect(foundValue('Адрес')).toBe('ул. Тестова 1, 1000 София');
  expect(foundValue('ДДС')).toBe(T.vatRegistered);
  for (const label of DATA_FIELDS) {
    expect(found.compareDocumentPosition(box(label)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // under what was found
  }
  expect(box('Име').value).toBe('Фирма Г ЕООД');
  expect(box('ДДС номер').value).toBe(`BG${EIK.firmaG}`);
  const fromVies = screen.getByText(T.fromVies);
  expect(box('Име').getAttribute('aria-describedby')?.split(' ')).toContain(fromVies.id); // next to the name
  expect(button(T.save)).toBeTruthy();
});

test('К3: Enter in the field "ЕИК" does the same as "Намери"', async () => {
  await openAddCompany();
  type(T.eik, EIK.firmaG);
  const form = box(T.eik).closest('form');
  if (form === null) throw new Error('the field "ЕИК" is not in a form, so Enter does nothing');
  expect(form.querySelector('button[type="submit"]')?.textContent).toBe(T.find); // Enter presses the submit button of the form
  fireEvent.submit(form);
  await screen.findByText(T.found, undefined, WAIT);
  expect(foundValue('Фирма')).toBe('Фирма Г ЕООД');
});

test('К4: "Друг ЕИК" on the step "Данни" goes back to the step "ЕИК" with an empty field and without what was found', async () => {
  await openAddCompany();
  await find(EIK.firmaG);
  fireEvent.click(screen.getByRole('button', { name: T.otherEik }));
  await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Име' })).toBeNull(), WAIT);
  expect(box(T.eik).value).toBe('');
  expect(box(T.eik).disabled).toBe(false);
  expect(button(T.find)).toBeTruthy();
  expect(screen.queryByText(T.found)).toBeNull();
  expect(screen.queryByText('Фирма Г ЕООД')).toBeNull();
  // The next company does not get the data of the one before it.
  await find(EIK.firmaD);
  expect(box('Име').value).toBe('');
  expect(box('ДДС номер').value).toBe('');
});

test('К5: "Намери" with the ЕИК of Фирма Д shows "Няма данни във VIES, въведи ги на ръка" and the empty fields', async () => {
  await openAddCompany();
  await find(EIK.firmaD);
  expect(screen.getByText(T.viesNoData)).toBeTruthy();
  expect(screen.queryByText(T.found)).toBeNull();
  expect(screen.queryByText(T.fromVies)).toBeNull();
  for (const label of ['Име', 'ДДС номер', 'ДДС регистрация от', 'Улица', 'Номер', 'Град', 'Пощенски код', 'Област', 'Телефон', 'Имейл']) {
    expect(box(label).value).toBe('');
  }
});

test('К5: "Намери" with the ЕИК of Фирма Е shows "VIES не отговаря, въведи данните на ръка" and the same empty fields', async () => {
  await openAddCompany();
  await find(EIK.firmaE);
  expect(screen.getByText(T.viesDown)).toBeTruthy();
  expect(screen.queryByText(T.found)).toBeNull();
  for (const label of ['Име', 'ДДС номер', 'ДДС регистрация от', 'Улица', 'Номер', 'Град', 'Пощенски код', 'Област', 'Телефон', 'Имейл']) {
    expect(box(label).value).toBe('');
  }
});

test('К5: when the api of the lookup itself fails, the screen says "VIES не отговаря, въведи данните на ръка" and the fields are filled by hand', async () => {
  server.use(http.get(`${API_URL}/api/v1/registry/eik/:eik`, () => HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })));
  await openAddCompany();
  await find(EIK.firmaE);
  expect(screen.getByText(T.viesDown)).toBeTruthy();
});

test('К6: saving Фирма Г with its data shows the message "Фирма Г ЕООД е добавена." and sends the same body as before', async () => {
  await openAddCompany();
  await find(EIK.firmaG);
  type('Улица', 'ул. Тестова');
  type('Номер', '1');
  type('Град', 'София');
  type('Пощенски код', '1000');
  fireEvent.click(button(T.save));
  expect(await screen.findByText(T.added, undefined, WAIT)).toBeTruthy();
  expect(state.posts).toHaveLength(1);
  expect(state.posts[0]).toMatchObject({
    eik: EIK.firmaG, name: 'Фирма Г ЕООД', vatNumber: `BG${EIK.firmaG}`, vatRegisteredFrom: null, street: 'ул. Тестова',
    streetNo: '1', city: 'София', postalCode: '1000', region: null, country: 'BG', phone: null, email: null,
  });
  expect(state.posts[0]?.['startDate']).toMatch(/^\d{4}-\d{2}-01$/); // INV-82: the 1st of the current month by default
});

test('К7: when "Документи" is on in the menu of the company, the save lands on /c/{companyId}/documents', async () => {
  await openAddCompany(true);
  await find(EIK.firmaG);
  fireEvent.click(button(T.save));
  await waitFor(() => expect(window.location.pathname).toBe(`/c/${NEW_ID}/documents`), WAIT);
  expect(await screen.findByText(T.added, undefined, WAIT)).toBeTruthy(); // К14: over the screen I land on
});

test('К7: while "Документи" is not on yet, the save lands on the card of the company with the data and "Води се от"', async () => {
  await openAddCompany(false);
  await find(EIK.firmaG);
  fireEvent.click(button(T.save));
  await waitFor(() => expect(window.location.pathname).toBe(`/c/${NEW_ID}`), WAIT);
  const start = String(state.posts[0]?.['startDate']);
  const [y, m, d] = start.split('-');
  expect(await screen.findByText(`Води се от ${d}.${m}.${y}`, undefined, WAIT)).toBeTruthy();
  expect(box('Име').value).toBe('Фирма Г ЕООД');
  expect(box('ДДС номер').value).toBe(`BG${EIK.firmaG}`);
});

test('К7: the row "Документи" that the save reads is in company-nav-items.ts, with the address /c/$companyId/documents', async () => {
  vi.resetModules();
  const { companyNavItems } = await import('../../fragments/company-nav/company-nav-items');
  expect(companyNavItems.find((item) => item.id === 'documents')?.to).toBe('/c/$companyId/documents');
});

// The message tied to a field (aria-describedby), the way a screen reader reads it "next to" the field.
function describedBy(label: string): string {
  const ids = box(label).getAttribute('aria-describedby')?.split(' ') ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
}

test('К8: "Запиши" without a name or without a start date shows "Задължително поле" next to the empty field and saves nothing', async () => {
  await openAddCompany();
  await find(EIK.firmaG);
  type('Име', '');
  fireEvent.click(button(T.save));
  await waitFor(() => expect(describedBy('Име')).toContain(T.required), WAIT);
  expect(describedBy('Дата на старт')).not.toContain(T.required); // only next to the empty field
  // ADR-001 §11: the first wrong field gets the focus, and the summary at the top of the form links to it.
  await waitFor(() => expect(document.activeElement).toBe(box('Име')), WAIT);
  const summary = screen.getByText('Има 1 грешка във формата').closest('[role="alert"]');
  expect(summary?.querySelector('a')?.getAttribute('href')).toBe(`#${box('Име').id}`);
  expect(summary !== null && (summary.compareDocumentPosition(box('Име')) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).toBe(true);

  type('Име', 'Фирма Г ЕООД');
  type('Дата на старт', '');
  fireEvent.blur(box('Дата на старт'));
  fireEvent.click(button(T.save));
  await waitFor(() => expect(describedBy('Дата на старт')).toContain(T.required), WAIT);
  expect(describedBy('Име')).not.toContain(T.required);
  await waitFor(() => expect(document.activeElement).toBe(box('Дата на старт')), WAIT);
  expect(state.posts).toHaveLength(0);
  expect(window.location.pathname).toBe('/companies/new');
});

test('К8: an ЕИК already in my workspace is refused with "Фирмата вече е в кантората" and a link to that company', async () => {
  state.duplicate = true;
  await openAddCompany();
  await find(EIK.firmaA);
  type('Име', 'Фирма А ЕООД');
  fireEvent.click(button(T.save));
  const alert = await screen.findByRole('alert', undefined, WAIT);
  expect(within(alert).getByText(T.duplicate)).toBeTruthy();
  expect(within(alert).getByRole('link').getAttribute('href')).toBe(`/c/${EXISTING_ID}`);
  // ADR-001 §11: "Грешка без поле е горе във формата"; it takes the focus, so a phone scrolls to it from "Запиши".
  expect(alert.compareDocumentPosition(box(T.eik)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(alert), WAIT);
  expect(window.location.pathname).toBe('/companies/new');
  expect(screen.queryByText(/е добавена\.$/)).toBeNull();
});

test('К8: "Запиши" pressed twice fast sends one request, so one company is created', async () => {
  await openAddCompany();
  await find(EIK.firmaG);
  const save = button(T.save);
  fireEvent.click(save);
  fireEvent.click(save);
  await screen.findByText(T.added, undefined, WAIT);
  expect(state.posts).toHaveLength(1);
});

test('К12: "Добави фирма" is a page, not a dialog: the link back "Табло" to /, the title "Добави фирма", the muted line and both steps in one card under them', async () => {
  await openAddCompany();
  expect(screen.queryByRole('dialog')).toBeNull();
  const back = screen.getByRole('link', { name: T.back });
  expect(back.getAttribute('href')).toBe('/');
  const title = screen.getByRole('heading', { level: 1, name: T.title });
  const lead = screen.getByText(T.lead);
  expect(back.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(title.compareDocumentPosition(lead) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(lead.className.split(/\s+/)).toContain('text-muted-foreground');

  const card = box(T.eik).closest('[data-slot="card"]');
  expect(card).not.toBeNull();
  expect(card?.className.split(/\s+/)).toContain('bg-card'); // the white card of the theme
  expect(lead.compareDocumentPosition(card as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(document.querySelectorAll('main [data-slot="card"]')).toHaveLength(1);

  await find(EIK.firmaG);
  expect(box('Име').closest('[data-slot="card"]')).toBe(screen.getByText(T.found).closest('[data-slot="card"]'));
  expect(document.querySelectorAll('main [data-slot="card"]')).toHaveLength(1); // the same one card on the step "Данни"
  expect(screen.getByRole('heading', { level: 1, name: T.title })).toBeTruthy();
});

test('К13: the only orange button of the step "ЕИК" is "Намери"; of the step "Данни" it is "Запиши", under the fields, and "Друг ЕИК" is a link; what was found is a column of pairs with a muted label under "Намерихме фирмата във VIES."', async () => {
  await openAddCompany();
  expect(orangeButtons()).toEqual([T.find]);

  await find(EIK.firmaG);
  expect(orangeButtons()).toEqual([T.save]);
  for (const label of DATA_FIELDS) {
    expect(box(label).compareDocumentPosition(button(T.save)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // under the fields
  }
  const other = screen.getByRole('button', { name: T.otherEik });
  expect(other.className).toContain('underline'); // the look of a link (components/button, `link`)
  expect(other.className.split(/\s+/)).not.toContain('bg-primary');

  const found = screen.getByText(T.found);
  const terms = screen.getAllByRole('term');
  expect(terms.map((el) => el.textContent)).toEqual(['Фирма', 'Адрес', 'ДДС']);
  for (const term of terms) {
    expect(term.className.split(/\s+/)).toContain('text-muted-foreground');
    expect(found.compareDocumentPosition(term) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
});

test('К14: the message "Фирма Г ЕООД е добавена." is a toast of the app (sonner), shown over the screen I land on', async () => {
  await openAddCompany(false);
  await find(EIK.firmaG);
  fireEvent.click(button(T.save));
  const message = await screen.findByText(T.added, undefined, WAIT);
  const toast = message.closest('[data-sonner-toast]');
  expect(toast).not.toBeNull();
  expect(toast?.className.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-full', 'bg-inverse'])); // the dark pill of the theme
  expect(toast?.closest('[data-sonner-toaster]')?.getAttribute('data-y-position')).toBe('bottom');
  expect(toast?.closest('[data-sonner-toaster]')?.getAttribute('data-x-position')).toBe('center');
  await waitFor(() => expect(window.location.pathname).toBe(`/c/${NEW_ID}`), WAIT);
  expect(screen.getByText(T.added)).toBeTruthy(); // still there on the card of the company
  expect(message.closest('main')).toBeNull(); // over the screen, not a part of it
});

// INV-83 "Фирмата тръгва от датата на старт": "Дата на старт" and "Регистрирана на" on the step "Данни" (К1, К4, К9,
// К10), with the texts of the task. "Днес" is fixed: only Date is replaced, the timers run. The same against the real
// api: e2e/scenarios/inv83-start.spec.ts and s07-start.spec.ts.
describe('INV-83: the start date on the step "Данни"', { timeout: 30_000 }, () => {
  const INV83 = {
    registeredOn: 'Регистрирана на',
    invalidDate: 'Невалидна дата', // К9
    tooLate: 'Датата на старт може да е най-късно до края на следващия месец', // К9
    tooEarly: 'Датата на старт може да е най-рано 01.01.2026', // К9
    registeredAfter: 'Не може да е след датата на старт', // К10
  };

  function typeDate(label: string, text: string): void {
    type(label, text);
    fireEvent.blur(box(label));
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  test('К1: at 00:30 on 01.12.2026 in Sofia (30.11.2026, 22:30 UTC) "Дата на старт" is 01.12.2026', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-30T22:30:00.000Z') });
    await openAddCompany();
    await find(EIK.firmaD);
    expect(box('Дата на старт').value).toBe('01.12.2026'); // К1
    expect(box(INV83.registeredOn).value).toBe(''); // "Регистрирана на" is optional
  });

  test('К9: 31.11.2026, 01.01.2027 and 01.12.2025 each say why under "Дата на старт", and "Запиши" is not active', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-30T08:00:00.000Z') }); // "днес е 30.11.2026"
    await openAddCompany();
    await find(EIK.firmaD);
    type('Име', 'Фирма Д ООД');
    for (const [text, message] of [
      ['31.11.2026', INV83.invalidDate],
      ['01.01.2027', INV83.tooLate],
      ['01.12.2025', INV83.tooEarly],
    ] as const) {
      typeDate('Дата на старт', text);
      await waitFor(() => expect(describedBy('Дата на старт')).toContain(message), WAIT); // К9: под полето
      expect(button(T.save).disabled).toBe(true); // К9: „Запиши“ не е активен
    }
    typeDate('Дата на старт', '31.12.2026'); // the last day allowed on 30.11.2026
    await waitFor(() => expect(button(T.save).disabled).toBe(false), WAIT);
    expect(state.posts).toHaveLength(0);
  });

  test('К10: "Регистрирана на" after the start date says "Не може да е след датата на старт" and nothing is saved', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-30T08:00:00.000Z') });
    await openAddCompany();
    await find(EIK.firmaD);
    type('Име', 'Фирма Д ООД');
    typeDate('Дата на старт', '01.09.2026');
    typeDate(INV83.registeredOn, '15.09.2026');
    await waitFor(() => expect(describedBy(INV83.registeredOn)).toContain(INV83.registeredAfter), WAIT); // К10
    expect(button(T.save).disabled).toBe(true);
    fireEvent.submit(box('Име').closest('form') ?? document.body); // Enter in a field submits the form too
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(state.posts).toHaveLength(0); // К10: "нищо не се записва"
  });

  test('К4: "Регистрирана на" 15.03.2026 with the start 15.03.2026 goes with the POST as registeredOn', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-30T08:00:00.000Z') });
    await openAddCompany();
    await find(EIK.firmaD);
    type('Име', 'Фирма Д ООД');
    typeDate('Дата на старт', '15.03.2026');
    typeDate(INV83.registeredOn, '15.03.2026');
    await waitFor(() => expect(button(T.save).disabled).toBe(false), WAIT);
    fireEvent.click(button(T.save));
    await waitFor(() => expect(state.posts).toHaveLength(1), WAIT);
    expect(state.posts[0]).toMatchObject({ startDate: '2026-03-15', registeredOn: '2026-03-15' }); // К4
  });
});
