// @vitest-environment jsdom
// INV-224 "Добавям продукт или услуга: от „Добави“ до реда в списъка": the page „Продукти и услуги“ of a company and its
// dialog, the whole app (App) rendered in jsdom at /c/{companyId}/products. The api is a small store of this test that
// keeps what is written to it (the mocks of INV-150 keep no state) and checks a body with the schemas of the contract
// (packages/shared, `createProductSchema`, `updateProductSchema`). К10 (the choice of a product) is in
// fragments/products/product-picker.test.tsx; К11 and К12 in a real browser (another workspace, the orange button, the
// keyboard, the visible focus, axe) and the path against the real api are in e2e/scenarios (s32-produkti,
// inv224-produkti).
//
// The data is the one of the task: Фирма А ЕООД with „1 · Консултантски услуги“ (услуга, час, 100,00 €) and
// „2 · Лаптоп“ (стока, бр., 1 000,00 €). The texts are those of the criteria and of the approved sketches.
//
// What this test assumes of the page: the list is a table named „Продукти и услуги“ with the cells code, name, kind,
// unit, price and the actions; the search is a searchbox; the dialog has role "dialog" and is named by its title; every
// field is named by its label; „Вид“ is a group of the buttons „Услуга“ and „Стока“; „Мерна единица“ is a combobox.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createProductSchema, productCodeExistsMessage, updateProductSchema, type Product } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { ReactElement } from 'react';
import { toast as sonnerToast } from 'sonner';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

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
const API_URL = 'https://api-probe224.invoicely-test.example.bg';
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e24';
const ME = {
  id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e01',
  email: 'maria@kantora-a.test',
  fullName: 'Мария Тестова',
  workspaces: [{ id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e02', name: 'Кантора А', role: 'workspace_owner' }],
};

const USLUGI: Product = {
  id: '0193d224-0001-7a00-8000-000000000001', code: '1', name: 'Консултантски услуги', kind: 'service', unitCode: 'HUR',
  cn8Code: '00000000', defaultUnitPrice: '100', isActive: true, version: 1,
};
const LAPTOP: Product = {
  id: '0193d224-0002-7a00-8000-000000000002', code: '2', name: 'Лаптоп', kind: 'goods', unitCode: 'H87',
  cn8Code: '84713000', defaultUnitPrice: '1000', isActive: true, version: 1,
};

// The texts of the task, exactly as written there.
const T = {
  title: 'Продукти и услуги',
  company: 'Фирма А ЕООД', // К2
  add: 'Добави', // К1
  empty: 'Още няма продукти и услуги. Добави първия, за да го избираш в редовете на фактурата.', // К1
  change: 'Промени', // К2
  stop: 'Спри', // К2
  start: 'Пусни', // К9
  stopped: 'спрян', // К9
  search: 'Търси продукт или услуга', // К3
  noMatch: 'Няма продукти и услуги по търсенето', // К3
  dialog: 'Нов продукт или услуга', // К4
  name: 'Име', // К4
  price: 'Цена без ДДС', // К4
  optional: 'по избор', // К4
  changeDetails: 'Промени вид, код, мярка', // К4
  kind: 'Вид', // К5
  service: 'Услуга',
  goods: 'Стока',
  code: 'Код', // К5
  unit: 'Мерна единица', // К5
  cn8: 'Код по КН', // К5
  hideDetails: 'Скрий детайлите', // К5
  save: 'Запиши',
  cancel: 'Откажи', // К12
  required: 'Задължително поле', // К6
  cn8Wrong: 'Кодът по КН е 8 цифри', // К6
  codeExists: 'Вече има продукт с код 1', // К6
  added: 'Добавено: Обучение', // К7
  saved: 'Записано: Лаптоп', // К8
  conflict: 'Продуктът е променен от Мария Тестова в 14:05. Твоите промени не са записани.', // К8
  stoppedToast: 'Спрян: Лаптоп', // К9
  startedToast: 'Пуснат: Лаптоп', // К9
  noAccess: 'Нямаш достъп до тази фирма', // К11
  toDashboard: 'Към таблото', // К11
  retry: 'Опитай пак',
};

const WAIT = { timeout: 5_000 };

const LIST = `${API_URL}/api/v1/companies/:companyId/products`;
const NEXT_CODE = `${LIST}/next-code`;
const ONE = `${LIST}/:productId`;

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

// The products the api of this test keeps: a POST adds one, a PATCH changes one, nothing removes one.
let stored: Product[] = [];

const lower = (text: string) => text.toLocaleLowerCase('bg');

function validationFailed(issues: readonly { path: PropertyKey[]; code: string; message: string }[]) {
  const fields = issues.map((i) => ({ path: i.path.map(String).join('.'), code: i.code, message: i.message }));
  return apiError(400, 'VALIDATION_FAILED', 'Поправи отбелязаните полета', { fields });
}

const storeHandlers = [
  http.get(NEXT_CODE, () => {
    const numbers = stored.map((p) => p.code).filter((code) => /^\d+$/.test(code)).map(Number);
    return HttpResponse.json({ code: String(Math.max(0, ...numbers) + 1) });
  }),
  http.get(LIST, ({ request }) => {
    const query = new URL(request.url).searchParams;
    const q = query.get('q') ?? '';
    const items = stored
      .filter((p) => query.get('active') !== 'true' || p.isActive)
      .filter((p) => q === '' || lower(`${p.code} ${p.name}`).includes(lower(q)));
    return HttpResponse.json({ items, nextCursor: null });
  }),
  http.post(LIST, async ({ request }) => {
    const parsed = createProductSchema.safeParse(await request.json());
    if (!parsed.success) return validationFailed(parsed.error.issues);
    if (stored.some((p) => p.code === parsed.data.code)) return apiError(409, 'PRODUCT_CODE_EXISTS', productCodeExistsMessage(parsed.data.code));
    const created: Product = { id: `0193d224-00${String(stored.length + 1).padStart(2, '0')}-7a00-8000-0000000000aa`, ...parsed.data, version: 1 };
    stored.push(created);
    return HttpResponse.json(created, { status: 201 });
  }),
  http.patch(ONE, async ({ params, request }) => {
    const parsed = updateProductSchema.safeParse(await request.json());
    if (!parsed.success) return validationFailed(parsed.error.issues);
    const index = stored.findIndex((p) => p.id === String(params['productId']));
    const found = stored[index];
    if (found === undefined) return apiError(404, 'NOT_FOUND', 'Няма такъв продукт');
    const { version, ...changes } = parsed.data;
    if (version !== found.version) return apiError(409, 'VERSION_CONFLICT', 'Някой друг е сменил продукта. Отвори го наново.', { current: found });
    const changed = { ...found, ...Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)), version: found.version + 1 } as Product;
    stored[index] = changed;
    return HttpResponse.json(changed);
  }),
];

interface Call {
  readonly method: string;
  readonly path: string;
  readonly key: string | null;
  body: unknown;
}

// What the page asked the api, seen from the outside of the store.
const calls: Call[] = [];
const writes = (method: string) => calls.filter((c) => c.method === method && c.path.includes('/products'));

const server = setupServer(
  http.get(`${API_URL}/api/v1/me`, () => HttpResponse.json(ME)),
  http.get(`${API_URL}/api/v1/companies/:companyId`, ({ params }) => HttpResponse.json(companyOf(String(params['companyId'])))),
  ...storeHandlers,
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

// Every test starts the whole app anew; with all the test files running at once the first one needs more than the
// default 5 s for the files of the app, the screen and the dialog. Each wait inside a test keeps its own 5 s.
vi.setConfig({ testTimeout: 20_000 });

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
  stored = [{ ...USLUGI }, { ...LAPTOP }];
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

const listPath = (query = '') => `/c/${COMPANY_ID}/products${query}`;

// ---------------------------------------------------------------------------------------------------------------
// Helpers

const NBSP = ' ';
const plain = (text: string | null) => (text ?? '').replaceAll(NBSP, ' ').trim();

const main = () => within(screen.getByRole('main'));
const table = () => main().getByRole('table', { name: T.title });
const bodyRows = () => within(table()).getAllByRole('row').slice(1);
// A row as the criteria write it: „1 · Консултантски услуги · услуга · час · 100,00 €“ (the cells before the actions).
const rowTexts = () => bodyRows().map((row) => within(row).getAllByRole('cell').slice(0, 5).map((cell) => plain(cell.textContent)).join(' · '));
const rowOf = (name: string) => {
  const row = bodyRows().find((r) => plain(r.textContent).includes(name));
  if (row === undefined) throw new Error(`no row of ${name}`);
  return row;
};
const addButton = () => main().getByRole('button', { name: T.add });
const dialog = () => within(screen.getByRole('dialog'));
const field = (label: string) => dialog().getByRole('textbox', { name: label });

function describedText(el: HTMLElement): string {
  const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
}

function type(el: HTMLElement, value: string): void {
  fireEvent.change(el, { target: { value } });
  fireEvent.blur(el);
}

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(el);
  });
}

async function openList(query = ''): Promise<void> {
  await open(listPath(query));
  await waitFor(() => expect(main().getByRole('heading', { level: 1, name: T.title })).toBeTruthy(), WAIT);
}

async function openListWithRows(count: number, query = ''): Promise<void> {
  await openList(query);
  await waitFor(() => expect(bodyRows()).toHaveLength(count), WAIT);
}

async function openDialog(title = T.dialog): Promise<void> {
  await waitFor(() => expect(screen.getByRole('dialog', { name: title })).toBeTruthy(), WAIT);
  await waitFor(() => expect(field(T.name)).toBeTruthy(), WAIT);
}

async function openNew(): Promise<void> {
  await openListWithRows(2);
  await click(addButton());
  await openDialog();
}

async function openDetails(): Promise<void> {
  await click(dialog().getByRole('button', { name: T.changeDetails }));
  await waitFor(() => expect(dialog().getByRole('group', { name: T.kind })).toBeTruthy(), WAIT);
}

// „Запиши“ of a new product waits for the code the api proposes.
async function saveButton(): Promise<HTMLElement> {
  const button = dialog().getByRole('button', { name: T.save });
  await waitFor(() => expect(button).toHaveProperty('disabled', false), WAIT);
  return button;
}
const save = async () => click(await saveButton());
const noDialog = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
const toastShown = (text: string) => waitFor(() => expect(screen.getByText(text)).toBeTruthy(), WAIT);

// ---------------------------------------------------------------------------------------------------------------

describe('The four states of the page (ADR-001 §13)', () => {
  test('first load: a slow answer shows the skeleton of the table, then the rows', async () => {
    // The answer waits until the skeleton has been seen.
    let answer = (): void => undefined;
    const seen = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get(LIST, async () => {
        await seen;
        return HttpResponse.json({ items: stored, nextCursor: null });
      }),
    );
    await openList();
    await waitFor(() => expect(main().getByRole('table', { name: T.title }).getAttribute('aria-busy')).toBe('true'), WAIT);
    answer();
    await waitFor(() => expect(bodyRows()).toHaveLength(2), WAIT);
    expect(table().getAttribute('aria-busy')).toBeNull();
  });

  test('error: a failed load says so with „Опитай пак“, which loads the list', async () => {
    // The list fails until „Опитай пак“ is pressed, however many times the page asks for it before that.
    let failing = true;
    server.use(http.get(LIST, () => (failing ? apiError(500, 'INTERNAL', 'Грешка') : undefined)));
    await openList();
    const retry = await waitFor(() => main().getByRole('button', { name: T.retry }), WAIT);
    expect(main().queryByRole('table')).toBeNull();
    failing = false;
    await click(retry);
    await waitFor(() => expect(bodyRows()).toHaveLength(2), WAIT);
  });

  // The empty page is К1 and the page with data К2, below.
});

describe('К1: a company without products', () => {
  test('К1: one muted line „Още няма продукти и услуги. Добави първия, за да го избираш в редовете на фактурата.“ and the button „Добави“', async () => {
    stored = [];
    await openList();
    await waitFor(() => expect(main().getByText(T.empty)).toBeTruthy(), WAIT);
    expect(addButton()).toBeTruthy();
    expect(main().queryByRole('table')).toBeNull();
    expect(main().getAllByRole('button', { name: T.add })).toHaveLength(1); // the one „Добави“ is the one of the title
  });
});

describe('К2: the list', () => {
  test('К2: „1 · Консултантски услуги · услуга · час · 100,00 €“ and „2 · Лаптоп · стока · бр. · 1 000,00 €“, each with „Промени“ and „Спри“', async () => {
    await openListWithRows(2);
    expect(rowTexts()).toEqual(['1 · Консултантски услуги · услуга · час · 100,00 €', '2 · Лаптоп · стока · бр. · 1 000,00 €']);
    for (const row of bodyRows()) {
      expect(within(row).getByRole('button', { name: T.change })).toBeTruthy();
      expect(within(row).getByRole('button', { name: T.stop })).toBeTruthy();
    }
  });

  test('К2: the thousands and the sign of the euro are split by no-break spaces (ADR-001 §7)', async () => {
    await openListWithRows(2);
    expect(within(rowOf('Лаптоп')).getAllByRole('cell')[4]?.textContent).toBe(`1${NBSP}000,00${NBSP}€`);
  });

  test('К2: a product without a price shows an empty cell; a price with more than 2 decimals shows them all', async () => {
    stored = [
      { ...USLUGI, defaultUnitPrice: null },
      { ...LAPTOP, defaultUnitPrice: '0.1234' },
    ];
    await openListWithRows(2);
    expect(rowTexts()).toEqual(['1 · Консултантски услуги · услуга · час · ', '2 · Лаптоп · стока · бр. · 0,1234 €']);
  });

  test('К2: over the list is the title „Продукти и услуги“ with the muted line „Фирма А ЕООД“', async () => {
    await openListWithRows(2);
    expect(main().getByRole('heading', { level: 1, name: T.title })).toBeTruthy();
    await waitFor(() => expect(main().getByText(T.company)).toBeTruthy(), WAIT);
  });
});

describe('К3: the search', () => {
  test('К3: „лап“ in „Търси продукт или услуга“ leaves only „Лаптоп“ and is kept in the address', async () => {
    await openListWithRows(2);
    fireEvent.change(main().getByRole('searchbox', { name: T.search }), { target: { value: 'лап' } });
    await waitFor(() => expect(rowTexts()).toEqual(['2 · Лаптоп · стока · бр. · 1 000,00 €']), WAIT);
    expect(new URLSearchParams(window.location.search).get('q')).toBe('лап');
  });

  test('К3: the search survives a reload: the address with „лап“ opens the list searched, with the text in the field', async () => {
    await openListWithRows(1, `?q=${encodeURIComponent('лап')}`);
    expect(rowTexts()).toEqual(['2 · Лаптоп · стока · бр. · 1 000,00 €']);
    expect((main().getByRole('searchbox', { name: T.search }) as HTMLInputElement).value).toBe('лап');
  });

  test('К3: „няма такъв“ gives „Няма продукти и услуги по търсенето“', async () => {
    await openListWithRows(2);
    fireEvent.change(main().getByRole('searchbox', { name: T.search }), { target: { value: 'няма такъв' } });
    await waitFor(() => expect(main().getByText(T.noMatch)).toBeTruthy(), WAIT);
    expect(main().queryByRole('table')).toBeNull();
    expect(main().queryByText(T.empty)).toBeNull();
  });
});

describe('К4: the dialog „Нов продукт или услуга“', () => {
  test('К4: „Добави“ opens the dialog over the list with two fields, „Име“ and „Цена без ДДС“ (по избор)', async () => {
    await openNew();
    expect(dialog().getAllByRole('textbox').map((el) => el.getAttribute('id'))).toEqual([field(T.name).getAttribute('id'), field(T.price).getAttribute('id')]);
    expect(describedText(field(T.price))).toContain(T.optional);
    expect(window.location.pathname).toBe(listPath()); // К12: a dialog on the page, not a page of its own
    // The list stays under the dialog (hidden from a screen reader while the dialog is open).
    expect(screen.getByRole('table', { name: T.title, hidden: true })).toBeTruthy();
  });

  test('К4: the rest is collapsed with the defaults „вид услуга · код 3 · мярка час“ and the link „Промени вид, код, мярка“', async () => {
    await openNew();
    const summary = dialog().getByRole('button', { name: T.changeDetails }).closest('div');
    await waitFor(() => expect(plain(summary?.textContent ?? '')).toContain('код 3'), WAIT);
    const text = plain(summary?.textContent ?? '');
    expect(text).toContain('вид услуга');
    expect(text).toContain('мярка час');
    expect(dialog().queryByRole('group', { name: T.kind })).toBeNull();
    expect(dialog().queryByRole('textbox', { name: T.code })).toBeNull();
    expect(dialog().queryByRole('combobox', { name: T.unit })).toBeNull();
  });
});

describe('К5: the details', () => {
  test('К5: „Промени вид, код, мярка“ shows „Вид“ (Услуга, Стока), „Код“ and „Мерна единица“', async () => {
    await openNew();
    await openDetails();
    const kinds = within(dialog().getByRole('group', { name: T.kind })).getAllByRole('button');
    expect(kinds.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([[T.service, 'true'], [T.goods, 'false']]);
    expect((field(T.code) as HTMLInputElement).value).toBe('3');
    expect(plain(dialog().getByRole('combobox', { name: T.unit }).textContent)).toBe('час');
    expect(dialog().queryByRole('textbox', { name: T.cn8 })).toBeNull(); // only for „Стока“
  });

  test('К5: „Стока“ makes the unit „бр.“ and shows „Код по КН“ (по избор); „Услуга“ takes them back', async () => {
    await openNew();
    await openDetails();
    await click(dialog().getByRole('button', { name: T.goods }));
    expect(plain(dialog().getByRole('combobox', { name: T.unit }).textContent)).toBe('бр.');
    expect(describedText(field(T.cn8))).toContain(T.optional);
    await click(dialog().getByRole('button', { name: T.service }));
    expect(plain(dialog().getByRole('combobox', { name: T.unit }).textContent)).toBe('час');
    expect(dialog().queryByRole('textbox', { name: T.cn8 })).toBeNull();
  });

  test('К5: „Скрий детайлите“ collapses them and loses nothing typed', async () => {
    await openNew();
    type(field(T.name), 'Монитор');
    await openDetails();
    await click(dialog().getByRole('button', { name: T.goods }));
    type(field(T.code), 'МОН-1');
    type(field(T.cn8), '85285210');
    await click(dialog().getByRole('button', { name: T.hideDetails }));
    expect(dialog().queryByRole('textbox', { name: T.code })).toBeNull();
    const summary = plain(dialog().getByRole('button', { name: T.changeDetails }).closest('div')?.textContent ?? '');
    expect(summary).toContain('вид стока');
    expect(summary).toContain('код МОН-1');
    expect(summary).toContain('мярка бр.');
    expect((field(T.name) as HTMLInputElement).value).toBe('Монитор');
    await openDetails();
    expect((field(T.code) as HTMLInputElement).value).toBe('МОН-1');
    expect((field(T.cn8) as HTMLInputElement).value).toBe('85285210');
    await save();
    await noDialog();
    expect(writes('POST')[0]?.body).toEqual({ code: 'МОН-1', name: 'Монитор', kind: 'goods', unitCode: 'H87', cn8Code: '85285210' });
  });
});

describe('К6: the errors', () => {
  test('К6: „Запиши“ with an empty name writes „Задължително поле“ under it and sends nothing', async () => {
    await openNew();
    await save();
    await waitFor(() => expect(describedText(field(T.name))).toContain(T.required), WAIT);
    expect(field(T.name).getAttribute('aria-invalid')).toBe('true');
    expect(writes('POST')).toHaveLength(0);
    expect(screen.getByRole('dialog', { name: T.dialog })).toBeTruthy();
  });

  test('К6: the code by КН „8471300“ gives „Кодът по КН е 8 цифри“ and no product is made', async () => {
    await openNew();
    type(field(T.name), 'Монитор');
    await openDetails();
    await click(dialog().getByRole('button', { name: T.goods }));
    type(field(T.cn8), '8471300');
    await save();
    await waitFor(() => expect(describedText(field(T.cn8))).toContain(T.cn8Wrong), WAIT);
    expect(writes('POST')).toHaveLength(0);
    expect(stored).toHaveLength(2);
    expect((field(T.name) as HTMLInputElement).value).toBe('Монитор');
  });

  test('К6: a price that is not a number is not dropped in silence: the field says why and no product is made', async () => {
    await openNew();
    type(field(T.name), 'Обучение');
    type(field(T.price), 'шейсет');
    await save();
    await waitFor(() => expect(describedText(field(T.price))).toContain('Въведи число с до 4 знака след запетаята'), WAIT);
    expect(document.activeElement).toBe(field(T.price));
    expect(writes('POST')).toHaveLength(0);
    expect(stored).toHaveLength(2);
    expect(screen.getByRole('dialog', { name: T.dialog })).toBeTruthy();
  });

  test('К6: a taken code gives „Вече има продукт с код 1“ under „Код“ with the details open; the dialog stays with what was typed and no second product is made', async () => {
    await openNew();
    type(field(T.name), 'Обучение');
    type(field(T.price), '60');
    await openDetails();
    type(field(T.code), '1');
    await click(dialog().getByRole('button', { name: T.hideDetails }));
    await save();
    await waitFor(() => expect(dialog().getByRole('textbox', { name: T.code })).toBeTruthy(), WAIT); // the details opened by themselves
    expect(describedText(field(T.code))).toContain(T.codeExists);
    expect(screen.getByRole('dialog', { name: T.dialog })).toBeTruthy();
    expect((field(T.name) as HTMLInputElement).value).toBe('Обучение');
    expect(plain((field(T.price) as HTMLInputElement).value)).toBe('60');
    expect(stored.map((p) => p.name)).toEqual(['Консултантски услуги', 'Лаптоп']);
  });
});

describe('К7: a new product', () => {
  test('К7: „Обучение“ with the price 60: the dialog closes, the row „3 · Обучение · услуга · час · 60,00 €“ is in the list and „Добавено: Обучение“ comes up', async () => {
    await openNew();
    type(field(T.name), 'Обучение');
    type(field(T.price), '60');
    await save();
    await noDialog();
    await waitFor(() => expect(rowTexts()).toContain('3 · Обучение · услуга · час · 60,00 €'), WAIT);
    await toastShown(T.added);
    const [post] = writes('POST');
    expect(post?.body).toEqual({ code: '3', name: 'Обучение', kind: 'service', unitCode: 'HUR', defaultUnitPrice: '60' });
    expect(post?.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(window.location.pathname).toBe(listPath());
  });

  test('К7: the row stays after a reload', async () => {
    await openNew();
    type(field(T.name), 'Обучение');
    type(field(T.price), '60');
    await save();
    await noDialog();
    await openListWithRows(3);
    expect(rowTexts()[2]).toBe('3 · Обучение · услуга · час · 60,00 €');
  });

  test('К7: two quick presses of „Запиши“ make one product', async () => {
    await openNew();
    type(field(T.name), 'Обучение');
    type(field(T.price), '60');
    const button = await saveButton();
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await noDialog();
    await waitFor(() => expect(bodyRows()).toHaveLength(3), WAIT);
    expect(writes('POST')).toHaveLength(1);
    expect(stored.filter((p) => p.name === 'Обучение')).toHaveLength(1);
  });

  test('К7: the next „Добави“ proposes the next code, 4', async () => {
    await openNew();
    type(field(T.name), 'Обучение');
    await save();
    await noDialog();
    await click(addButton());
    await openDialog();
    const summary = dialog().getByRole('button', { name: T.changeDetails }).closest('div');
    await waitFor(() => expect(plain(summary?.textContent ?? '')).toContain('код 4'), WAIT);
  });
});

describe('К8: a change', () => {
  async function openLaptop(): Promise<void> {
    await openListWithRows(2);
    await click(within(rowOf('Лаптоп')).getByRole('button', { name: T.change }));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy(), WAIT);
    await waitFor(() => expect((field(T.name) as HTMLInputElement).value).toBe('Лаптоп'), WAIT);
  }

  test('К8: „Промени“ on „Лаптоп“, the price 950 and „Запиши“: the row shows 950,00 € and „Записано: Лаптоп“ comes up', async () => {
    await openLaptop();
    expect(plain((field(T.price) as HTMLInputElement).value)).toBe('1 000');
    type(field(T.price), '950');
    await save();
    await noDialog();
    await waitFor(() => expect(rowTexts()).toContain('2 · Лаптоп · стока · бр. · 950,00 €'), WAIT);
    await toastShown(T.saved);
    expect(writes('PATCH')).toHaveLength(1);
    expect(writes('PATCH')[0]?.path.endsWith(`/products/${LAPTOP.id}`)).toBe(true);
    expect(writes('PATCH')[0]?.body).toEqual({ version: 1, defaultUnitPrice: '950' }); // only what changed, with the version read
    expect(writes('POST')).toHaveLength(0);
  });

  test('К8: the dialog of a change is the same one, with the kind, the code and the unit of the product collapsed', async () => {
    await openLaptop();
    const summary = plain(dialog().getByRole('button', { name: T.changeDetails }).closest('div')?.textContent ?? '');
    expect(summary).toContain('вид стока');
    expect(summary).toContain('код 2');
    expect(summary).toContain('мярка бр.');
  });

  test('К8: changed by another meanwhile: „Продуктът е променен от Мария Тестова в 14:05. Твоите промени не са записани.“; the dialog stays with my price', async () => {
    await openLaptop();
    const current = { ...LAPTOP, name: 'Лаптоп 15', version: 2 };
    server.use(
      http.patch(ONE, () =>
        apiError(409, 'VERSION_CONFLICT', 'Някой друг е сменил продукта. Отвори го наново.', {
          current,
          changedBy: { id: ME.id, name: 'Мария Тестова' },
          changedAt: '2026-12-01T12:05:00Z', // 14:05 in Sofia
        }),
      ),
    );
    type(field(T.price), '950');
    await save();
    await waitFor(() => expect(dialog().getByText(T.conflict)).toBeTruthy(), WAIT);
    expect(plain((field(T.price) as HTMLInputElement).value)).toBe('950');
    expect(stored.find((p) => p.id === LAPTOP.id)?.defaultUnitPrice).toBe('1000');
    expect(screen.queryByText(T.saved)).toBeNull();
  });

  test('К8: a conflict that does not say who and when (the api of INV-156 answers only the product) still says the changes are not saved', async () => {
    await openLaptop();
    stored[1] = { ...LAPTOP, name: 'Лаптоп 15', version: 2 }; // another session saved first
    type(field(T.price), '950');
    await save();
    await waitFor(() => expect(dialog().getByText('Продуктът е променен междувременно. Твоите промени не са записани.')).toBeTruthy(), WAIT);
    expect(plain((field(T.price) as HTMLInputElement).value)).toBe('950');
    expect(stored[1]?.defaultUnitPrice).toBe('1000');
  });
});

describe('К9: stop and start', () => {
  test('К9: „Спри“ on „Лаптоп“: the grey chip „спрян“ next to the name, the link becomes „Пусни“ and „Спрян: Лаптоп“ comes up', async () => {
    await openListWithRows(2);
    await click(within(rowOf('Лаптоп')).getByRole('button', { name: T.stop }));
    await waitFor(() => expect(within(rowOf('Лаптоп')).getByRole('button', { name: T.start })).toBeTruthy(), WAIT);
    const chip = within(rowOf('Лаптоп')).getByText(T.stopped);
    expect(chip.closest('[data-tone]')?.getAttribute('data-tone')).toBe('neutral'); // grey
    expect(within(rowOf('Лаптоп')).queryByRole('button', { name: T.stop })).toBeNull();
    await toastShown(T.stoppedToast);
    expect(writes('PATCH')[0]?.body).toEqual({ version: 1, isActive: false });
    expect(within(rowOf('Консултантски услуги')).queryByText(T.stopped)).toBeNull(); // an active product has no chip
  });

  test('К9: it is so after a reload too; „Пусни“ brings it back with „Пуснат: Лаптоп“; nothing is deleted', async () => {
    stored[1] = { ...LAPTOP, isActive: false, version: 2 };
    await openListWithRows(2);
    expect(within(rowOf('Лаптоп')).getByText(T.stopped)).toBeTruthy();
    await click(within(rowOf('Лаптоп')).getByRole('button', { name: T.start }));
    await waitFor(() => expect(within(rowOf('Лаптоп')).getByRole('button', { name: T.stop })).toBeTruthy(), WAIT);
    expect(within(rowOf('Лаптоп')).queryByText(T.stopped)).toBeNull();
    await toastShown(T.startedToast);
    expect(writes('PATCH')[0]?.body).toEqual({ version: 2, isActive: true });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(stored).toHaveLength(2);
  });
});

describe('К11: no access', () => {
  test('К11: 403 from the api shows „Нямаш достъп до тази фирма“ with a link to the dashboard and nothing of the company', async () => {
    server.use(
      http.get(LIST, () => apiError(403, 'FORBIDDEN', T.noAccess)),
      http.get(NEXT_CODE, () => apiError(403, 'FORBIDDEN', T.noAccess)),
      http.get(`${API_URL}/api/v1/companies/:companyId`, () => apiError(403, 'FORBIDDEN', T.noAccess)),
    );
    await open(listPath());
    await waitFor(() => expect(main().getByText(T.noAccess)).toBeTruthy(), WAIT);
    expect(main().getByRole('link', { name: T.toDashboard }).getAttribute('href')).toBe('/');
    expect(main().queryByRole('button', { name: T.add })).toBeNull();
    expect(main().queryByText(T.company)).toBeNull();
    expect(main().queryByRole('table')).toBeNull();
  });
});

describe('К12: the page and its dialog', () => {
  test('К12: „Откажи“ closes the dialog without a save', async () => {
    await openNew();
    type(field(T.name), 'Обучение');
    await click(dialog().getByRole('button', { name: T.cancel }));
    await noDialog();
    expect(writes('POST')).toHaveLength(0);
    expect(rowTexts()).toHaveLength(2);
  });

  test('К12: Esc closes the dialog too, without a save', async () => {
    await openNew();
    type(field(T.name), 'Обучение');
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    });
    await noDialog();
    expect(writes('POST')).toHaveLength(0);
  });

  test('К12: a dialog opened again is empty: nothing of the one closed stays', async () => {
    await openNew();
    type(field(T.name), 'Обучение');
    await click(dialog().getByRole('button', { name: T.cancel }));
    await noDialog();
    await click(addButton());
    await openDialog();
    expect((field(T.name) as HTMLInputElement).value).toBe('');
  });

  test('К12: there is no page of one product: adding and changing happen on the address of the list', async () => {
    await openListWithRows(2);
    expect(within(rowOf('Лаптоп')).queryByRole('link')).toBeNull(); // a row leads nowhere
    await click(within(rowOf('Лаптоп')).getByRole('button', { name: T.change }));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy(), WAIT);
    expect(window.location.pathname).toBe(listPath());
  });

  test('К12: every field of the dialog has a label', async () => {
    await openNew();
    await openDetails();
    await click(dialog().getByRole('button', { name: T.goods }));
    for (const label of [T.name, T.price, T.code, T.cn8]) expect(field(label)).toBeTruthy();
    expect(dialog().getByRole('combobox', { name: T.unit })).toBeTruthy();
    expect(dialog().getByRole('group', { name: T.kind })).toBeTruthy();
  });
});
