// @vitest-environment jsdom
// INV-83 "Фирмата тръгва от датата на старт: периоди и сметкоплан": the sections „Периоди“ and „Сметкоплан“ of the card
// of a company and "Дата на старт" on the card (К2, К3, К5, К7, К8, К9, К14, К15). The whole app (App) is rendered in
// jsdom, with the api answered by the MSW mocks of the contract (periods.mocks.ts, chart-accounts.mocks.ts) and the
// company of this test (GET, PATCH /companies/{companyId} are M1 routes without mocks). The same criteria against the
// real api are in e2e/scenarios/inv83-start.spec.ts.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { chartAccountsHandlers } from '../../shared/api/mocks/chart-accounts.mocks';
import { periodsHandlers } from '../../shared/api/mocks/periods.mocks';

vi.mock('../../shared/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../shared/auth')>();
  return {
    ...actual,
    hasSession: async () => true,
    accessToken: async () => null,
    sessionEmail: async () => 'maria@kantora-a.test',
  };
});

// "днес е 30.11.2026" (10:00 in Sofia), for the limits of the start date; only Date is replaced, the timers run.
const NOW = new Date('2026-11-30T08:00:00.000Z');

// An address nobody really reaches: MSW answers it.
const API_URL = 'https://api-probe83.invoicely-test.example.bg';
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e83';
const ME = {
  id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e01',
  email: 'maria@kantora-a.test',
  fullName: 'Мария Тестова',
  workspaces: [{ id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e02', name: 'Кантора А', role: 'workspace_owner' }],
};
const COMPANY = {
  id: COMPANY_ID,
  workspaceId: ME.workspaces[0]?.id,
  eik: '203456783',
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
  startDate: '2026-09-01',
  registeredOn: null,
  startDateLocked: false,
  version: 1,
  role: 'accountant',
  updatedAt: '2026-11-30T08:00:00Z',
  updatedBy: { id: ME.id, fullName: ME.fullName },
};

// Texts of the task, exactly as written there.
const T = {
  periods: 'Периоди',
  chart: 'Сметкоплан',
  accounting: 'Счетоводство', // К2
  vat: 'ДДС', // К2
  open: 'отворен', // К2
  noAccess: 'Нямаш достъп до тази фирма', // К15
  startDate: 'Дата на старт',
  save: 'Запиши',
  lockedNote: 'Фирмата има записи. Датата на старт е заключена.', // К8
  tooLate: 'Датата на старт може да е най-късно до края на следващия месец', // К9
  tooEarly: 'Датата на старт може да е най-рано 01.01.2026', // К9
};

// The first render of the whole app imports the lazy screens; under the full parallel run it takes seconds.
const WAIT = { timeout: 10_000 };
const COMPANY_URL = `${API_URL}/api/v1/companies/:companyId`;

const patches: unknown[] = [];
let company: Record<string, unknown> = COMPANY;

const server = setupServer(
  http.get(`${API_URL}/api/v1/me`, () => HttpResponse.json(ME)),
  http.get(COMPANY_URL, () => HttpResponse.json(company)),
  http.patch(COMPANY_URL, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    patches.push(body);
    company = { ...company, ...body, version: 2 };
    return HttpResponse.json(company);
  }),
  ...periodsHandlers,
  ...chartAccountsHandlers,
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
  patches.length = 0;
  company = COMPANY;
});

afterEach(() => {
  server.resetHandlers();
  cleanup();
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

function rowOf(...texts: string[]): HTMLElement {
  // A text may be in two cells of a row: 503 is the code and the code by НАП.
  const found = screen.getAllByRole('row').find((r) => texts.every((t) => within(r).queryAllByText(t).length > 0));
  if (!found) throw new Error(`no row with ${texts.join(', ')}`);
  return found;
}

function startDateField(): HTMLInputElement {
  const field = screen.getByRole('textbox', { name: T.startDate });
  if (!(field instanceof HTMLInputElement)) throw new Error('"Дата на старт" is not a text field');
  return field;
}

function typeStartDate(text: string): void {
  const field = startDateField();
  fireEvent.change(field, { target: { value: text } });
  fireEvent.blur(field);
}

describe('„Периоди“', { timeout: 30_000 }, () => {
  test('К2, К3: the months 09.2026 to 12.2026, each with „Счетоводство“ and „ДДС“, all „отворен“, and the year 2026 from 01.01.2026 to 31.12.2026', async () => {
    await open(`/c/${COMPANY_ID}/periods`);
    await waitFor(() => rowOf('09.2026', T.accounting), WAIT);
    for (const month of ['09.2026', '10.2026', '11.2026', '12.2026']) {
      expect(within(rowOf(month, T.accounting)).getByText(T.open)).toBeTruthy(); // К2
      expect(within(rowOf(month, T.vat)).getByText(T.open)).toBeTruthy(); // К2
    }
    expect(screen.queryByText('08.2026')).toBeNull();
    expect(screen.queryByText('01.2027')).toBeNull();
    expect(screen.queryByText(/заключен/)).toBeNull(); // К2: "всички „отворен“"
    expect(screen.getByText(/2026: от 01\.01\.2026 до 31\.12\.2026/)).toBeTruthy(); // К3
    expect(screen.getByText(/^Фирма А ЕООД · месеците от датата на старт/)).toBeTruthy(); // the name of the company under the title
  });

  test('К15: without an access only „Нямаш достъп до тази фирма“ is shown', async () => {
    server.use(http.get(COMPANY_URL, forbidden), http.get(`${COMPANY_URL}/periods`, forbidden));
    await open(`/c/${COMPANY_ID}/periods`);
    await waitFor(() => screen.getByText(T.noAccess), WAIT); // К15
    expect(screen.queryByText(/Фирма А ЕООД/)).toBeNull();
    expect(screen.queryByText(T.open)).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('„Сметкоплан“', { timeout: 30_000 }, () => {
  test('К5, К14: 503 „Разплащателна сметка в основна валута“, активна, with its code by НАП; no control writes the chart', async () => {
    await open(`/c/${COMPANY_ID}/chart-accounts`);
    await waitFor(() => rowOf('503'), WAIT);
    const row503 = rowOf('503', 'Разплащателна сметка в основна валута');
    expect(within(row503).getByText('активна')).toBeTruthy(); // К5
    expect(within(rowOf('601', 'Разходи за материали')).getByText('60105')).toBeTruthy(); // the code by НАП of 601
    expect(screen.getByRole('columnheader', { name: 'Код по НАП' })).toBeTruthy(); // К5
    // К14: the only controls are the links of the sections and of the shell; nothing adds, changes, hides or archives.
    // INV-217: the link back „Табло“ of the start of the screen (PageHeader) comes first.
    const main = screen.getByRole('main');
    expect(within(main).queryAllByRole('button')).toEqual([]);
    expect(within(main).queryAllByRole('textbox')).toEqual([]);
    const links = within(main).getAllByRole('link').map((l) => l.textContent);
    // INV-86 К19: the sections lead to „Задачи“ and „Срокове“ too.
    expect(links).toEqual(['Табло', 'Данни на фирмата', T.periods, T.chart, 'Задачи', 'Срокове']);
  });

  test('К15: without an access only „Нямаш достъп до тази фирма“ is shown', async () => {
    server.use(http.get(COMPANY_URL, forbidden), http.get(`${COMPANY_URL}/chart-accounts`, forbidden));
    await open(`/c/${COMPANY_ID}/chart-accounts`);
    await waitFor(() => screen.getByText(T.noAccess), WAIT); // К15
    expect(screen.queryByText('Разплащателна сметка в основна валута')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('"Дата на старт" on the card', { timeout: 30_000 }, () => {
  test('К7: the card has the sections and the start date; a new date goes to the api with „Запиши“', async () => {
    await open(`/c/${COMPANY_ID}`);
    await waitFor(() => startDateField(), WAIT);
    expect(startDateField().value).toBe('01.09.2026');
    expect(screen.getByRole('link', { name: T.periods }).getAttribute('href')).toBe(`/c/${COMPANY_ID}/periods`);
    expect(screen.getByRole('link', { name: T.chart }).getAttribute('href')).toBe(`/c/${COMPANY_ID}/chart-accounts`);

    typeStartDate('01.07.2026');
    fireEvent.click(screen.getByRole('button', { name: T.save }));
    await waitFor(() => expect(patches).toEqual([{ startDate: '2026-07-01', version: 1 }]), WAIT); // К7
    await waitFor(() => expect(startDateField().value).toBe('01.07.2026'), WAIT);
  });

  test('К8: with records the start date is read only, with the note', async () => {
    company = { ...COMPANY, startDateLocked: true };
    await open(`/c/${COMPANY_ID}`);
    await waitFor(() => screen.getByText(T.lockedNote), WAIT); // К8
    expect(startDateField().disabled).toBe(true); // К8: "само за четене"
    expect(startDateField().value).toBe('01.09.2026');
  });

  test('К9: a start date after the end of the next month or before 01.01.2026 says so and „Запиши“ is not active', async () => {
    await open(`/c/${COMPANY_ID}`);
    await waitFor(() => startDateField(), WAIT);
    const save = () => screen.getByRole('button', { name: T.save }) as HTMLButtonElement;

    typeStartDate('01.01.2027');
    await waitFor(() => screen.getByText(T.tooLate), WAIT); // К9 (today is 30.11.2026)
    expect(save().disabled).toBe(true);

    typeStartDate('01.12.2025');
    await waitFor(() => screen.getByText(T.tooEarly), WAIT); // К9
    expect(save().disabled).toBe(true);

    typeStartDate('31.11.2026');
    await waitFor(() => screen.getByText('Невалидна дата'), WAIT); // К9
    expect(save().disabled).toBe(true);
    expect(patches).toEqual([]);
  });
});
