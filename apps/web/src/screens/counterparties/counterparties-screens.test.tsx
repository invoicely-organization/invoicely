// @vitest-environment jsdom
// INV-223 "Добавям контрагент: от ЕИК до картата му": the three pages of the counterparties of a company (the list,
// "Нов контрагент", the card), the whole app (App) rendered in jsdom at their addresses, with the api answered by the
// MSW mocks of the contract of INV-132 (`counterpartiesHandlers`, `registryHandlers`); a test replaces only the answer
// the mocks do not give (an empty list, 403, 409, 503, a delay) with `server.use`. К14 (the choice of a counterparty) is
// in fragments/counterparties/counterparty-picker.test.tsx; К16 in a real browser (axe, the visible focus) and the path
// against the real api are in e2e/scenarios (inv223-kontragenti, s30, s31).
//
// The data is the one of the task: Фирма А ЕООД with Иван Тестов, Клиент Две ЕООД (999000120), Клиент Едно ООД
// (999000113, BG999000113, ул. Тестова 5, 1000 София) and Kunde GmbH (DE999000138, Berlin). The texts are those of the
// criteria and of the approved sketches.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { ReactElement } from 'react';
import { toast as sonnerToast } from 'sonner';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { counterpartiesHandlers } from '../../services/mocks/counterparties';
import { registryHandlers } from '../../services/mocks/registry.mocks';

vi.mock('../../helpers/auth/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../helpers/auth/auth')>();
  return {
    ...actual,
    hasSession: async () => true,
    accessToken: async () => null,
    sessionEmail: async () => 'maria@kantora-a.test',
  };
});

// An address nobody really reaches: MSW answers it.
const API_URL = 'https://api-probe223.invoicely-test.example.bg';
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e23';
const ME = {
  id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e01',
  email: 'maria@kantora-a.test',
  fullName: 'Мария Тестова',
  workspaces: [{ id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e02', name: 'Кантора А', role: 'workspace_owner' }],
};

// The ids of the mocks of INV-132 (services/mocks/counterparties.ts).
const ID = {
  edno: '0193d132-0001-7a00-8000-000000000001',
  dve: '0193d132-0002-7a00-8000-000000000002',
  kunde: '0193d132-0003-7a00-8000-000000000003',
  ivan: '0193d132-0004-7a00-8000-000000000004',
  created: '0193d132-00aa-7a00-8000-0000000000aa',
};

// The texts of the task, exactly as written there.
const T = {
  title: 'Контрагенти',
  company: 'Фирма А ЕООД',
  add: 'Добави контрагент',
  empty: 'Още няма контрагенти. Добави първия: името идва от VIES по ЕИК.', // К1
  search: 'Търси контрагент', // К2
  noMatch: 'Няма контрагенти по търсенето', // К2
  newTitle: 'Нов контрагент', // К3
  eik: 'ЕИК',
  eikHint: 'Името, ДДС номерът и адресът идват от VIES.', // К3; INV-227 К5
  notBg: 'Не е българска фирма', // К3
  save: 'Запиши',
  fromVies: 'от VIES', // К4
  addressTitle: 'Адрес за фактурата', // К4
  addressFromVies: 'Адрес за фактурата, от VIES · можеш да го промениш', // INV-227 К13
  change: 'Промени вид, име, латиница, сметки', // К4
  added: 'Клиент Едно ООД е добавен.', // К8
  invalidEik: 'Невалиден ЕИК', // К5
  viesNoData: 'Няма данни във VIES, въведи ги на ръка', // К5
  viesDown: 'VIES не отговаря, въведи данните на ръка', // К5
  type: 'Вид', // К6
  types: ['Българска фирма', 'Фирма от ЕС', 'Фирма извън ЕС', 'Физическо лице'], // К6
  vatNumber: 'ДДС номер',
  name: 'Име',
  nameLatin: 'Име на латиница',
  country: 'Държава',
  registrationNumber: 'Регистров номер',
  ibans: 'Банкови сметки',
  iban: 'IBAN',
  addIban: 'Добави IBAN',
  remove: 'Махни',
  related: 'Свързано лице',
  hide: 'Скрий детайлите', // К6
  required: 'Задължително поле', // К7
  exists: 'Контрагентът вече съществува', // К9
  invalidIban: 'Невалиден IBAN', // К10
  ibanTwice: 'Тази сметка вече е добавена', // К10
  changeOnCard: 'Промени латиница, сметки, свързано лице', // К11
  check: 'Провери във VIES', // К11
  valid: 'Валиден във VIES на 01.12.2026, 10:05', // К11
  invalid: 'Невалиден във VIES на 01.12.2026, 10:05', // К11
  viesRetry: 'VIES не отговаря, опитай пак', // К11
  saved: 'Промените са записани.', // К12
  conflict: 'Контрагентът е променен от Мария Тестова в 14:05. Твоите промени не са записани.', // К12
  noAccess: 'Нямаш достъп до тази фирма', // К13
  toDashboard: 'Към таблото',
  retry: 'Опитай пак',
  street: 'Улица',
  streetNumber: '№',
  city: 'Град',
  postalCode: 'Пощенски код',
};

const WAIT = { timeout: 5_000 };

const LIST = `${API_URL}/api/v1/companies/:companyId/counterparties`;
const ONE = `${LIST}/:counterpartyId`;
const VIES_CHECK = `${ONE}/vies-check`;
const COMPANY = `${API_URL}/api/v1/companies/:companyId`;
const EIK_LOOKUP = `${API_URL}/api/v1/registry/eik/:eik`;

function apiError(status: number, code: string, message: string, details?: Record<string, unknown>) {
  return HttpResponse.json({ error: { code, message, ...(details === undefined ? {} : { details }) } }, { status });
}

function companyOf(id: string) {
  return {
    id, workspaceId: ME.workspaces[0]?.id, eik: '203456783', name: T.company, vatNumber: 'BG203456783', vatRegisteredFrom: '2024-03-01',
    street: null, streetNo: null, city: null, postalCode: null, region: null, country: 'BG', phone: null, email: null,
    startDate: '2026-09-01', registeredOn: null, startDateLocked: false, hasEmployees: true, version: 1, role: 'workspace_owner',
    updatedAt: '2026-11-30T08:00:00Z', updatedBy: { id: ME.id, fullName: ME.fullName },
  };
}

// Клиент Едно ООД as the api answers it after the save of К8 (no Latin name, no accounts: the defaults of the form).
const KLIENT_EDNO = {
  id: ID.created, type: 'bg_company', idType: 10, name: 'Клиент Едно ООД', nameLatin: null, eik: '999000113',
  vatNumber: 'BG999000113', registrationNumber: null, country: 'BG', street: 'ул. Тестова', streetNumber: '5', city: 'София',
  postalCode: '1000', region: null, ibans: [], relatedPartyFrom: null, relatedPartyTo: null, lastViesCheck: null, version: 1,
};

interface Call {
  readonly method: string;
  readonly path: string;
  readonly key: string | null;
  body: unknown;
}

// What the screens asked the api, seen from the outside of the mocks.
const calls: Call[] = [];
const writes = (method: string) => calls.filter((c) => c.method === method && c.path.includes('/counterparties'));

const server = setupServer(
  http.get(`${API_URL}/api/v1/me`, () => HttpResponse.json(ME)),
  http.get(COMPANY, ({ params }) => HttpResponse.json(companyOf(String(params['companyId'])))),
  ...registryHandlers,
  ...counterpartiesHandlers,
);

server.events.on('request:start', ({ request }) => {
  const call: Call = { method: request.method, path: new URL(request.url).pathname, key: request.headers.get('Idempotency-Key'), body: undefined };
  calls.push(call);
  if (request.method === 'GET') return;
  void request
    .clone()
    .json()
    .then((body: unknown) => {
      call.body = body;
    })
    .catch(() => undefined);
});

beforeAll(() => {
  vi.stubEnv('VITE_API_URL', API_URL);
  server.listen();
});

afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  calls.length = 0;
});

afterEach(() => {
  server.resetHandlers();
  cleanup();
  sonnerToast.dismiss(); // sonner keeps its toasts outside the app: the next test must not see this one's message
});

// A fresh app at an address: new modules (router, cache).
async function open(path: string): Promise<void> {
  cleanup();
  window.history.replaceState(null, '', path);
  vi.resetModules();
  const { App } = await import('../../app/app');
  const app: ReactElement = <App />;
  render(app);
}

const listPath = (query = '') => `/c/${COMPANY_ID}/counterparties${query}`;
const newPath = () => `/c/${COMPANY_ID}/counterparties/new`;
const cardPath = (id: string) => `/c/${COMPANY_ID}/counterparties/${id}`;

// ---------------------------------------------------------------------------------------------------------------
// Helpers

const main = () => within(screen.getByRole('main'));
const field = (label: string) => main().getByRole('textbox', { name: label });
const queryField = (label: string) => main().queryByRole('textbox', { name: label });
const button = (name: string) => main().getByRole('button', { name });
const saveButton = () => button(T.save);

function describedText(el: HTMLElement): string {
  const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
}

function type(el: HTMLElement, value: string): void {
  fireEvent.change(el, { target: { value } });
}

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(el);
  });
}

async function heading(name: string): Promise<void> {
  await waitFor(() => expect(main().getByRole('heading', { level: 1, name })).toBeTruthy(), WAIT);
}

async function openNew(): Promise<void> {
  await open(newPath());
  await heading(T.newTitle);
  await waitFor(() => expect(field(T.eik)).toBeTruthy(), WAIT);
}

async function typeEik(eik: string): Promise<void> {
  type(field(T.eik), eik);
}

// "Нов контрагент" with ЕИК 999000113 looked up: the name and the address fields are on the page.
async function newFromVies(): Promise<void> {
  await openNew();
  await typeEik('999000113');
  await waitFor(() => expect(field(T.street)).toBeTruthy(), WAIT);
}

function fillAddress(): void {
  type(field(T.street), 'ул. Тестова');
  type(field(T.streetNumber), '5');
  type(field(T.city), 'София');
  type(field(T.postalCode), '1000');
}

async function openCard(id: string, name: string): Promise<void> {
  await open(cardPath(id));
  await heading(name);
}

// The buttons of the main action (the orange ones): `default` of components/button.tsx is `bg-primary`.
function orangeButtons(): string[] {
  return [...screen.getByRole('main').querySelectorAll<HTMLElement>('[data-slot="button"]')]
    .filter((b) => b.classList.contains('bg-primary'))
    .map((b) => (b.textContent ?? '').trim());
}

function rowNames(): string[] {
  const table = main().getByRole('table', { name: T.title });
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0]?.textContent ?? '');
}

// POST /counterparties saves Клиент Едно ООД (the mocks keep no state, and their list already has its ЕИК).
function savesKlientEdno(): void {
  server.use(
    http.post(LIST, () => HttpResponse.json(KLIENT_EDNO, { status: 201 })),
    http.get(ONE, ({ params }) => (params['counterpartyId'] === ID.created ? HttpResponse.json(KLIENT_EDNO) : undefined)),
  );
}

// ---------------------------------------------------------------------------------------------------------------

describe('Списъкът „Контрагенти“', () => {
  test('К1: a company without counterparties shows one muted line and the orange „Добави контрагент“', async () => {
    server.use(http.get(LIST, () => HttpResponse.json({ items: [], nextCursor: null })));
    await open(listPath());
    await waitFor(() => expect(main().getByText(T.empty)).toBeTruthy(), WAIT);
    const add = main().getByRole('link', { name: T.add });
    expect(add.getAttribute('href')).toBe(newPath());
    expect(orangeButtons()).toEqual([T.add]);
    expect(main().queryByRole('table')).toBeNull();
  });

  test('К2: four counterparties by name with ЕИК or VAT number, city and country; the name is bold', async () => {
    await open(listPath());
    await waitFor(() => expect(rowNames()).toEqual(['Иван Тестов', 'Клиент Две ЕООД', 'Клиент Едно ООД', 'Kunde GmbH']), WAIT);
    const table = main().getByRole('table', { name: T.title });
    const cells = (name: string) =>
      within(within(table).getByRole('row', { name: new RegExp(name) }))
        .getAllByRole('cell')
        .map((c) => c.textContent);
    expect(cells('Клиент Едно ООД')).toEqual(['Клиент Едно ООД', 'BG999000113', 'София', 'България']);
    expect(cells('Клиент Две ЕООД')).toEqual(['Клиент Две ЕООД', '999000120', '', 'България']);
    expect(cells('Kunde GmbH')).toEqual(['Kunde GmbH', 'DE999000138', 'Berlin', 'Германия']);
    expect(cells('Иван Тестов')).toEqual(['Иван Тестов', '', 'Пловдив', 'България']);
    const name = within(table).getByText('Клиент Едно ООД');
    expect(name.className).toMatch(/font-(semibold|bold)/);
  });

  test('К2: „клиент“ in „Търси контрагент“ leaves the two with „Клиент“ and goes into the address; it survives a reload', async () => {
    await open(listPath());
    await waitFor(() => expect(rowNames()).toHaveLength(4), WAIT);
    type(main().getByRole('searchbox', { name: T.search }), 'клиент');
    await waitFor(() => expect(rowNames()).toEqual(['Клиент Две ЕООД', 'Клиент Едно ООД']), WAIT);
    expect(new URLSearchParams(window.location.search).get('q')).toBe('клиент');

    // A reload: a fresh app at the same address.
    await open(`${window.location.pathname}${window.location.search}`);
    await waitFor(() => expect(rowNames()).toEqual(['Клиент Две ЕООД', 'Клиент Едно ООД']), WAIT);
    expect((main().getByRole('searchbox', { name: T.search }) as HTMLInputElement).value).toBe('клиент');
  });

  test('К2: „няма такъв“ gives „Няма контрагенти по търсенето“', async () => {
    await open(listPath());
    await waitFor(() => expect(rowNames()).toHaveLength(4), WAIT);
    type(main().getByRole('searchbox', { name: T.search }), 'няма такъв');
    await waitFor(() => expect(main().getByText(T.noMatch)).toBeTruthy(), WAIT);
    expect(main().queryByText(T.empty)).toBeNull();
  });

  test('К2: a click on a row, or Enter on a focused row, opens its card', async () => {
    await open(listPath());
    await waitFor(() => expect(rowNames()).toHaveLength(4), WAIT);
    await click(main().getByRole('row', { name: /Kunde GmbH/ }));
    await heading('Kunde GmbH');
    expect(window.location.pathname).toBe(cardPath(ID.kunde));

    await open(listPath());
    await waitFor(() => expect(rowNames()).toHaveLength(4), WAIT);
    const row = main().getByRole('row', { name: /Клиент Едно ООД/ });
    row.focus();
    await act(async () => {
      fireEvent.keyDown(row, { key: 'Enter' });
    });
    await heading('Клиент Едно ООД');
    expect(window.location.pathname).toBe(cardPath(ID.edno));
  });

  test('К15: the list is a page titled „Контрагенти“ with the muted line „Фирма А ЕООД“, no link back and one orange button', async () => {
    await open(listPath());
    await heading(T.title);
    await waitFor(() => expect(rowNames()).toHaveLength(4), WAIT);
    await waitFor(() => expect(main().getByText(T.company)).toBeTruthy(), WAIT);
    expect(main().queryByRole('link', { name: T.title })).toBeNull();
    expect(orangeButtons()).toEqual([T.add]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('the four states of the list: loading, empty, error with „Опитай пак“, data', async () => {
    server.use(
      http.get(LIST, async () => {
        await delay(600);
        return HttpResponse.json({ items: [], nextCursor: null });
      }),
    );
    await open(listPath());
    await waitFor(() => expect(main().getByRole('table', { busy: true })).toBeTruthy(), WAIT); // loading: the skeleton
    await waitFor(() => expect(main().getByText(T.empty)).toBeTruthy(), WAIT); // empty

    server.resetHandlers(); // the empty list of the first part goes; the mocks answer again
    let fails = true;
    server.use(http.get(LIST, () => (fails ? apiError(500, 'INTERNAL', 'Грешка') : undefined)));
    await open(listPath());
    await waitFor(() => expect(main().getByRole('button', { name: T.retry })).toBeTruthy(), WAIT); // error
    fails = false;
    await click(main().getByRole('button', { name: T.retry }));
    await waitFor(() => expect(rowNames()).toHaveLength(4), WAIT); // data
  });
});

describe('„Нов контрагент“', () => {
  test('К3: „Добави контрагент“ opens the page with only the field „ЕИК“, its hint and „Не е българска фирма“; „Запиши“ is not active', async () => {
    await open(listPath());
    await waitFor(() => expect(rowNames()).toHaveLength(4), WAIT);
    await click(main().getByRole('link', { name: T.add }));
    await heading(T.newTitle);
    await waitFor(() => expect(field(T.eik)).toBeTruthy(), WAIT);
    expect(window.location.pathname).toBe(newPath());
    expect(main().getAllByRole('textbox')).toHaveLength(1);
    expect(describedText(field(T.eik))).toContain(T.eikHint);
    expect(button(T.notBg)).toBeTruthy();
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    expect(main().queryByText(T.addressTitle)).toBeNull();
  });

  test('К4, INV-227 К13: ЕИК 999000113 brings „Клиент Едно ООД“ „от VIES“, „ДДС BG999000113“ and the address of VIES in the four fields, the rest collapsed', async () => {
    await newFromVies();
    expect(main().getByText('Клиент Едно ООД')).toBeTruthy();
    expect(main().getByText(T.fromVies)).toBeTruthy();
    expect(main().getByText('ДДС BG999000113')).toBeTruthy();
    expect(main().getByText(T.addressFromVies)).toBeTruthy();
    // „ул. Тестова  №5 ет.2 обл.СОФИЯ, гр.СОФИЯ 1000“, as the real VIES gives it; the region does not go in.
    const expected = { [T.street]: 'ул. Тестова', [T.streetNumber]: '5 ет.2', [T.city]: 'СОФИЯ', [T.postalCode]: '1000' };
    for (const [label, value] of Object.entries(expected)) expect((field(label) as HTMLInputElement).value, label).toBe(value);
    // „вид българска фирма · без име на латиница · без банкови сметки · не е свързано лице“
    const summary = main().getByRole('group', { name: /детайли/i });
    const text = (summary.textContent ?? '').replace(/\s+/g, ' ');
    for (const part of ['вид', 'българска фирма', 'без име на латиница', 'без банкови сметки', 'не е свързано лице']) expect(text).toContain(part);
    expect(button(T.change)).toBeTruthy();
    expect(queryField(T.nameLatin)).toBeNull();
    expect(queryField(T.iban)).toBeNull();
    expect((saveButton() as HTMLButtonElement).disabled).toBe(false);
  });

  test('К5: ЕИК 999000114 says „Невалиден ЕИК“ under the field and „Запиши“ stays not active', async () => {
    await openNew();
    await typeEik('999000114');
    await waitFor(() => expect(describedText(field(T.eik))).toContain(T.invalidEik), WAIT);
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    expect(queryField(T.name)).toBeNull();
  });

  test('К5: VIES without data says „Няма данни във VIES, въведи ги на ръка“, opens the details, and the save by hand passes', async () => {
    await openNew();
    await typeEik('999000145');
    await waitFor(() => expect(main().getByText(T.viesNoData)).toBeTruthy(), WAIT);
    expect(field(T.name)).toBeTruthy(); // the details opened by themselves
    expect(main().getByRole('group', { name: T.type })).toBeTruthy();
    type(field(T.name), 'Клиент Три ЕООД');
    await click(saveButton());
    await waitFor(() => expect(writes('POST')).toHaveLength(1), WAIT);
    await waitFor(() => expect(writes('POST')[0]?.body).toMatchObject({ type: 'bg_company', eik: '999000145', name: 'Клиент Три ЕООД' }), WAIT);
  });

  test('К5: VIES that does not answer says „VIES не отговаря, въведи данните на ръка“ and opens the details', async () => {
    await openNew();
    await typeEik('999000161');
    await waitFor(() => expect(main().getByText(T.viesDown)).toBeTruthy(), WAIT);
    expect(field(T.name)).toBeTruthy();
    expect((saveButton() as HTMLButtonElement).disabled).toBe(false);
  });

  test('К6: „Промени вид, име, латиница, сметки“ shows the type, ЕИК, VAT number, name, Latin name, the address, the accounts and „Свързано лице“; „Скрий детайлите“ keeps what was typed', async () => {
    await newFromVies();
    await click(button(T.change));
    const kinds = within(main().getByRole('group', { name: T.type })).getAllByRole('button');
    expect(kinds.map((b) => b.textContent)).toEqual(T.types);
    expect(kinds.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
    expect((field(T.eik) as HTMLInputElement).value).toBe('999000113');
    expect((field(T.vatNumber) as HTMLInputElement).value).toBe('BG999000113');
    expect((field(T.name) as HTMLInputElement).value).toBe('Клиент Едно ООД');
    expect(field(T.nameLatin)).toBeTruthy();
    for (const label of [T.street, T.streetNumber, T.city, T.postalCode]) expect(field(label)).toBeTruthy();
    expect(main().getByText(T.ibans)).toBeTruthy();
    expect(button(T.addIban)).toBeTruthy();
    expect(main().getByRole('checkbox', { name: T.related })).toBeTruthy();

    type(field(T.nameLatin), 'Klient Edno OOD');
    await click(button(T.hide));
    expect(queryField(T.nameLatin)).toBeNull();
    await click(button(T.change));
    expect((field(T.nameLatin) as HTMLInputElement).value).toBe('Klient Edno OOD'); // nothing typed is lost
  });

  test('К6: „Не е българска фирма“ opens the details; „Фирма от ЕС“ has „Държава“ with the EU without Bulgaria and no ЕИК; „Фирма извън ЕС“ has „Държава“ and „Регистров номер“; „Физическо лице“ has no ЕИК and no VAT number', async () => {
    await openNew();
    await click(button(T.notBg));
    const kind = (name: string) => within(main().getByRole('group', { name: T.type })).getByRole('button', { name });

    await click(kind('Фирма от ЕС'));
    expect(queryField(T.eik)).toBeNull();
    expect(field(T.vatNumber)).toBeTruthy();
    const country = main().getByRole('combobox', { name: T.country });
    type(country, 'ия');
    const options = await waitFor(() => {
      const found = screen.getAllByRole('option').map((o) => o.textContent ?? '');
      expect(found.length).toBeGreaterThan(3);
      return found;
    }, WAIT);
    expect(options.some((o) => o.includes('Германия'))).toBe(true);
    expect(options.some((o) => o.includes('България'))).toBe(false); // the EU without Bulgaria
    expect(options.some((o) => o.includes('Швейцария'))).toBe(false); // only the EU

    await click(kind('Фирма извън ЕС'));
    expect(queryField(T.eik)).toBeNull();
    expect(queryField(T.vatNumber)).toBeNull();
    expect(main().getByRole('combobox', { name: T.country })).toBeTruthy();
    expect(field(T.registrationNumber)).toBeTruthy();

    await click(kind('Физическо лице'));
    expect(queryField(T.eik)).toBeNull();
    expect(queryField(T.vatNumber)).toBeNull();
    expect(queryField(T.registrationNumber)).toBeNull();
    expect(main().queryByRole('combobox', { name: T.country })).toBeNull();
    expect(field(T.name)).toBeTruthy();
  });

  test('К7: „Запиши“ with an empty name says „Задължително поле“ under it, with the details open, and nothing is saved', async () => {
    await newFromVies();
    await click(button(T.change));
    type(field(T.name), '');
    await click(button(T.hide));
    await click(saveButton());
    await waitFor(() => expect(describedText(field(T.name))).toContain(T.required), WAIT); // the details are open again
    expect(writes('POST')).toHaveLength(0);
  });

  test('К7: an error of the server for the VAT number is under „ДДС номер“ and the focus is there', async () => {
    server.use(
      http.post(LIST, () =>
        apiError(400, 'VALIDATION_FAILED', 'Невалидни данни', {
          fields: [{ path: 'vatNumber', code: 'INVALID_VAT_NUMBER', message: 'Невалиден ДДС номер' }],
        }),
      ),
    );
    await newFromVies();
    await click(saveButton());
    await waitFor(() => expect(describedText(field(T.vatNumber))).toContain('Невалиден ДДС номер'), WAIT);
    await waitFor(() => expect(document.activeElement).toBe(field(T.vatNumber)), WAIT);
  });

  test('К8: the address and „Запиши“ open the card with „Клиент Едно ООД е добавен.“; two quick presses make one counterparty', async () => {
    savesKlientEdno();
    await newFromVies();
    fillAddress();
    const save = saveButton();
    await act(async () => {
      fireEvent.click(save);
      fireEvent.click(save);
    });
    await heading('Клиент Едно ООД');
    expect(window.location.pathname).toBe(cardPath(ID.created));
    await waitFor(() => expect(screen.getByText(T.added)).toBeTruthy(), WAIT); // the toast, at the bottom of the app
    const posts = writes('POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(posts[0]?.body).toMatchObject({
      type: 'bg_company', eik: '999000113', vatNumber: 'BG999000113', name: 'Клиент Едно ООД',
      street: 'ул. Тестова', streetNumber: '5', city: 'София', postalCode: '1000', ibans: [],
    });
  });

  test('К9: an ЕИК that already has a counterparty says „Контрагентът вече съществува“ with a link to its card; what was typed stays', async () => {
    await newFromVies(); // the mocks already have Клиент Едно ООД with 999000113
    fillAddress();
    await click(saveButton());
    const alert = await waitFor(() => {
      const found = main().getAllByRole('alert').find((a) => (a.textContent ?? '').includes(T.exists));
      if (found === undefined) throw new Error('no „Контрагентът вече съществува“');
      return found;
    }, WAIT);
    expect(within(alert).getByRole('link').getAttribute('href')).toBe(cardPath(ID.edno));
    expect((field(T.eik) as HTMLInputElement).value).toBe('999000113');
    expect((field(T.street) as HTMLInputElement).value).toBe('ул. Тестова');
    expect((field(T.city) as HTMLInputElement).value).toBe('София');
  });

  test('К10: a wrong IBAN is „Невалиден IBAN“; „bg75 finv 9150 1012 3456 78“ is added as „BG75 FINV 9150 1012 3456 78“; the same again is „Тази сметка вече е добавена“; „Махни“ removes it', async () => {
    await newFromVies();
    await click(button(T.change));
    type(field(T.iban), 'BG75FINV91501012345679');
    await click(button(T.addIban));
    expect(describedText(field(T.iban))).toContain(T.invalidIban);
    expect(main().queryByText(/BG75 FINV/)).toBeNull();

    type(field(T.iban), 'bg75 finv 9150 1012 3456 78');
    await click(button(T.addIban));
    expect(main().getByText('BG75 FINV 9150 1012 3456 78')).toBeTruthy();
    expect((field(T.iban) as HTMLInputElement).value).toBe('');

    type(field(T.iban), 'BG75FINV91501012345678');
    await click(button(T.addIban));
    expect(describedText(field(T.iban))).toContain(T.ibanTwice);
    expect(main().getAllByText('BG75 FINV 9150 1012 3456 78')).toHaveLength(1);

    await click(main().getByRole('button', { name: new RegExp(`^${T.remove}`) }));
    expect(main().queryByText('BG75 FINV 9150 1012 3456 78')).toBeNull();
  });

  test('К15: „Нов контрагент“ is a page with the link back „Контрагенти“, the line „Фирма А ЕООД“ and one orange button, „Запиши“; „Добави IBAN“ is not orange', async () => {
    await newFromVies();
    await click(button(T.change));
    expect(main().getByRole('link', { name: T.title }).getAttribute('href')).toBe(listPath());
    expect(main().getByText(T.company)).toBeTruthy();
    expect(orangeButtons()).toEqual([T.save]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('К16: every field of the form has a label', async () => {
    await newFromVies();
    await click(button(T.change));
    type(field(T.iban), 'bg75 finv 9150 1012 3456 78');
    await click(button(T.addIban));
    const unnamed = [...screen.getByRole('main').querySelectorAll<HTMLInputElement>('input, select, textarea')].filter(
      (el) => (el.labels?.length ?? 0) === 0 && !el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby'),
    );
    expect(unnamed.map((el) => el.outerHTML)).toEqual([]);
  });

  test('the four states of „Нов контрагент“: loading, only „ЕИК“ (empty), error with „Опитай пак“, the data of VIES', async () => {
    let fails = true;
    server.use(
      http.get(COMPANY, async () => {
        await delay(600);
        return fails ? apiError(500, 'INTERNAL', 'Грешка') : undefined;
      }),
    );
    await open(newPath());
    await waitFor(() => expect(main().getByRole('status')).toBeTruthy(), WAIT); // loading
    await waitFor(() => expect(main().getByRole('button', { name: T.retry })).toBeTruthy(), WAIT); // error
    fails = false;
    await click(main().getByRole('button', { name: T.retry }));
    await waitFor(() => expect(field(T.eik)).toBeTruthy(), WAIT); // empty: one field
    expect(main().getAllByRole('textbox')).toHaveLength(1);
    await typeEik('999000113');
    await waitFor(() => expect(main().getByText('ДДС BG999000113')).toBeTruthy(), WAIT); // data
  });
});

describe('Картата на контрагент', () => {
  test('К11: the card shows the name, the type, ЕИК, the VAT number and the address; the Latin name, the accounts and „свързано лице“ are collapsed', async () => {
    await openCard(ID.edno, 'Клиент Едно ООД');
    expect((field(T.name) as HTMLInputElement).value).toBe('Клиент Едно ООД');
    expect(main().getByRole('combobox', { name: T.type }).textContent).toContain('Българска фирма');
    expect((field(T.eik) as HTMLInputElement).value).toBe('999000113');
    expect((field(T.vatNumber) as HTMLInputElement).value).toBe('BG999000113');
    expect((field(T.street) as HTMLInputElement).value).toBe('ул. Тестова');
    expect((field(T.streetNumber) as HTMLInputElement).value).toBe('5');
    expect((field(T.city) as HTMLInputElement).value).toBe('София');
    expect((field(T.postalCode) as HTMLInputElement).value).toBe('1000');
    expect(queryField(T.nameLatin)).toBeNull();
    expect(queryField(T.iban)).toBeNull();
    expect(main().queryByRole('checkbox', { name: T.related })).toBeNull();
    await click(button(T.changeOnCard));
    expect((field(T.nameLatin) as HTMLInputElement).value).toBe('Klient Edno OOD');
    expect(main().getByText('BG75 FINV 9150 1012 3456 78')).toBeTruthy();
    expect(main().getByRole('checkbox', { name: T.related })).toBeTruthy();
  });

  test('К11: „Провери във VIES“ under the VAT number of Kunde GmbH is not active while it runs, then „Валиден във VIES на 01.12.2026, 10:05“', async () => {
    server.use(
      http.post(VIES_CHECK, async () => {
        await delay(300);
        return undefined; // then the mock answers: valid, checked at 01.12.2026, 10:05 in Sofia
      }),
    );
    await openCard(ID.kunde, 'Kunde GmbH');
    const check = button(T.check);
    await click(check);
    expect((button(T.check) as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(main().getByText(T.valid)).toBeTruthy(), WAIT);
    expect((button(T.check) as HTMLButtonElement).disabled).toBe(false);
    expect(writes('POST').filter((c) => c.path.endsWith('/vies-check'))).toHaveLength(1);
    expect(writes('POST')[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('К11: a number that is not valid says „Невалиден във VIES на 01.12.2026, 10:05“', async () => {
    server.use(
      http.post(VIES_CHECK, () =>
        HttpResponse.json({ valid: false, checkedAt: '2026-12-01T08:05:00Z', vatNumber: 'DE999000138', returnedName: null }, { status: 201 }),
      ),
    );
    await openCard(ID.kunde, 'Kunde GmbH');
    await click(button(T.check));
    await waitFor(() => expect(main().getByText(T.invalid)).toBeTruthy(), WAIT);
  });

  test('К11: VIES that does not answer says „VIES не отговаря, опитай пак“', async () => {
    server.use(http.post(VIES_CHECK, () => apiError(503, 'VIES_UNAVAILABLE', T.viesRetry)));
    await openCard(ID.kunde, 'Kunde GmbH');
    await click(button(T.check));
    await waitFor(() => expect(main().getByText(T.viesRetry)).toBeTruthy(), WAIT);
    expect((button(T.check) as HTMLButtonElement).disabled).toBe(false);
  });

  test('К11: a counterparty without a VAT number has no „Провери във VIES“', async () => {
    await openCard(ID.dve, 'Клиент Две ЕООД');
    expect(main().queryByRole('button', { name: T.check })).toBeNull();
    await openCard(ID.ivan, 'Иван Тестов');
    expect(main().queryByRole('button', { name: T.check })).toBeNull();
  });

  test('К12: a new city and „Запиши“ send the change with the version, say „Промените са записани.“ and stay on the card', async () => {
    await openCard(ID.edno, 'Клиент Едно ООД');
    type(field(T.city), 'Варна');
    await click(saveButton());
    await waitFor(() => expect(screen.getByText(T.saved)).toBeTruthy(), WAIT);
    expect(writes('PATCH')).toHaveLength(1);
    expect(writes('PATCH')[0]?.body).toEqual({ city: 'Варна', version: 1 });
    expect(window.location.pathname).toBe(cardPath(ID.edno));
    expect((field(T.city) as HTMLInputElement).value).toBe('Варна');
  });

  test('К12: a change by someone else meanwhile says who and when, and what was typed is not lost', async () => {
    server.use(
      http.patch(ONE, () =>
        apiError(409, 'VERSION_CONFLICT', 'Контрагентът е променен от друг', {
          current: {
            id: ID.edno, type: 'bg_company', idType: 10, name: 'Клиент Едно ООД', nameLatin: 'Klient Edno OOD', eik: '999000113',
            vatNumber: 'BG999000113', registrationNumber: null, country: 'BG', street: 'ул. Нова', streetNumber: '5', city: 'София',
            postalCode: '1000', region: null, ibans: ['BG75FINV91501012345678'], relatedPartyFrom: null, relatedPartyTo: null,
            lastViesCheck: null, version: 2,
          },
          changedBy: { id: '0193d132-0100-7a00-8000-000000000100', name: 'Мария Тестова' },
          changedAt: '2026-12-01T12:05:00Z',
        }),
      ),
    );
    await openCard(ID.edno, 'Клиент Едно ООД');
    type(field(T.city), 'Варна');
    await click(saveButton());
    await waitFor(() => expect(main().getByText(T.conflict)).toBeTruthy(), WAIT);
    expect((field(T.city) as HTMLInputElement).value).toBe('Варна');
    expect(screen.queryByText(T.saved)).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull(); // К15: no dialog here
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  test('К15: the card is a page with the link back „Контрагенти“, the line „Фирма А ЕООД“ and one orange button, „Запиши“; „Провери във VIES“ and „Махни“ are not orange', async () => {
    await openCard(ID.edno, 'Клиент Едно ООД');
    await click(button(T.changeOnCard));
    expect(main().getByRole('link', { name: T.title }).getAttribute('href')).toBe(listPath());
    await waitFor(() => expect(main().getByText(T.company)).toBeTruthy(), WAIT);
    expect(button(T.check)).toBeTruthy();
    expect(main().getByRole('button', { name: new RegExp(`^${T.remove}`) })).toBeTruthy();
    expect(orangeButtons()).toEqual([T.save]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // ADR-001 §3: a form with changes not saved asks before its page is left.
  test('a change not saved on the card asks „Имаш незаписани промени. Да ги откажа ли?“ before the page is left; „Остани“ keeps it', async () => {
    await openCard(ID.edno, 'Клиент Едно ООД');
    type(field(T.city), 'Варна');
    await click(main().getByRole('link', { name: T.title }));
    await waitFor(() => expect(screen.getByText('Имаш незаписани промени. Да ги откажа ли?')).toBeTruthy(), WAIT);
    await click(screen.getByRole('button', { name: 'Остани' }));
    expect(window.location.pathname).toBe(cardPath(ID.edno));
    expect((field(T.city) as HTMLInputElement).value).toBe('Варна');
  });

  test('what is typed on „Нов контрагент“ asks before the page is left; an empty form does not', async () => {
    await openNew();
    type(field(T.eik), '9990');
    await click(main().getByRole('link', { name: T.title }));
    await waitFor(() => expect(screen.getByText('Имаш незаписани промени. Да ги откажа ли?')).toBeTruthy(), WAIT);
    await click(screen.getByRole('button', { name: 'Откажи промените' }));
    await waitFor(() => expect(window.location.pathname).toBe(listPath()), WAIT);
    expect(screen.queryByText('Имаш незаписани промени. Да ги откажа ли?')).toBeNull();
  });

  test('the four states of the card: loading, not found (empty), error with „Опитай пак“, data', async () => {
    let fails = true;
    server.use(
      http.get(ONE, async () => {
        await delay(600);
        return fails ? apiError(500, 'INTERNAL', 'Грешка') : undefined;
      }),
    );
    await open(cardPath(ID.edno));
    await waitFor(() => expect(main().getByRole('status')).toBeTruthy(), WAIT); // loading
    await waitFor(() => expect(main().getByRole('button', { name: T.retry })).toBeTruthy(), WAIT); // error
    fails = false;
    await click(main().getByRole('button', { name: T.retry }));
    await heading('Клиент Едно ООД'); // data

    await open(cardPath('0193d132-0009-7a00-8000-000000000009'));
    await waitFor(() => expect(main().getByText('Контрагентът не е намерен')).toBeTruthy(), WAIT); // nothing to show
    expect(queryField(T.name)).toBeNull();
  });
});

describe('Достъп', () => {
  test('К13: without access to the company the list, „Нов контрагент“ and a card show only „Нямаш достъп до тази фирма“ with a link to the dashboard', async () => {
    const forbidden = () => apiError(403, 'FORBIDDEN', T.noAccess);
    for (const path of [listPath(), newPath(), cardPath(ID.edno)]) {
      server.use(http.get(COMPANY, forbidden), http.get(LIST, forbidden), http.get(ONE, forbidden), http.get(EIK_LOOKUP, forbidden));
      await open(path);
      await waitFor(() => expect(main().getByText(T.noAccess)).toBeTruthy(), WAIT);
      expect(main().getByRole('link', { name: T.toDashboard }).getAttribute('href')).toBe('/');
      expect(main().queryByRole('textbox')).toBeNull();
      expect(main().queryByRole('table')).toBeNull();
      expect(main().queryByText(/Клиент|Kunde/)).toBeNull();
      server.resetHandlers();
    }
  });
});
