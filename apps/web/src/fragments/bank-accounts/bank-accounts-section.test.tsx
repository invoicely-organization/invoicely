// @vitest-environment jsdom
// INV-92 "Банковите сметки на фирмата": the section „Банкови сметки“ of the card of a company (К1, К2, К3, К4, К9, К10,
// К11, К14, К15, К18, К19, К20, К21). The whole app (App) is rendered in jsdom at /c/{companyId}; the api is answered
// here by MSW with the shapes of the contract (packages/shared/src/api/bank-accounts.ts), and the bank accounts live in
// this file for the time of a test. The same criteria against the real api are in e2e/scenarios/inv92-bankovi-smetki.spec.ts.
import { bankAccountSchema, type BankAccount } from '@invoicely/shared';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { ReactElement } from 'react';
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

const API_URL = 'https://api-probe92.invoicely-test.example.bg';
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e92';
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
  section: 'Банкови сметки', // К18
  empty: 'Още няма банкови сметки', // К1
  add: 'Добави сметка', // К1, К18
  newTitle: 'Нова банкова сметка', // К19
  editTitle: 'Банкова сметка', // К20
  iban: 'IBAN',
  bank: 'Банка',
  currency: 'Валута',
  save: 'Запиши',
  cancel: 'Отказ',
  invalidIban: 'Невалиден IBAN', // К2
  required: 'Задължително поле', // К11
  exists: 'Тази сметка вече е добавена', // К7
  isDefault: 'по подразбиране', // К4, К20
  edit: 'Промени', // К20
  makeDefault: 'Направи по подразбиране', // К20
  remove: 'Махни', // К20
  noAccess: 'Нямаш достъп до тази фирма', // К15
  // К10: „Да махна ли сметката BG21 STSA …5678? Подсметката ѝ в сметкоплана също се маха.“: the question is the title
  // of the confirmation, the consequence the line under it.
  confirm: 'Да махна ли сметката BG21 STSA …5678?',
  confirmDetail: 'Подсметката ѝ в сметкоплана също се маха.',
  added: 'Сметката BG21 STSA …5678 е добавена.', // К21
  saved: 'Промените са записани.', // К21
  nowDefault: 'BG44 UNCR …5678 е сметката по подразбиране.', // К21
  removed: 'Сметката BG21 STSA …5678 е махната.', // К21
  conflict: 'Сметката е променена от Мария Тестова в 14:05. Твоите промени не са записани.', // К14
};

const DSK = 'BG21STSA93000012345678';
const UNICREDIT = 'BG44UNCR70001512345678';
const WAIT = { timeout: 10_000 };
const LIST_URL = `${API_URL}/api/v1/companies/:companyId/bank-accounts`;
const ONE_URL = `${LIST_URL}/:bankAccountId`;

let accounts: BankAccount[] = [];
let seq = 0;
const posts: unknown[] = [];
const patches: unknown[] = [];
let forbidden = false;
let conflictOnPatch = false;

function account(iban: string, bankName: string, currency: BankAccount['currency'], isDefault: boolean): BankAccount {
  seq += 1;
  return bankAccountSchema.parse({
    id: `0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9f${String(seq).padStart(2, '0')}`,
    iban,
    bankCode: iban.startsWith('BG') ? iban.slice(4, 8) : null,
    bankName,
    currency,
    isDefault,
    chartAccountId: `0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e${String(seq).padStart(2, '0')}`,
    version: 1,
    createdAt: '2026-11-30T08:00:00.000Z',
    updatedAt: '2026-11-30T08:00:00.000Z',
    updatedBy: { id: ME.id, fullName: ME.fullName },
  });
}

function noAccess() {
  return HttpResponse.json({ error: { code: 'FORBIDDEN', message: T.noAccess } }, { status: 403 });
}

const server = setupServer(
  http.get(`${API_URL}/api/v1/me`, () => HttpResponse.json(ME)),
  http.get(`${API_URL}/api/v1/companies/:companyId`, () => (forbidden ? noAccess() : HttpResponse.json(COMPANY))),
  http.get(LIST_URL, () => (forbidden ? noAccess() : HttpResponse.json({ items: accounts, nextCursor: null }))),
  http.post(LIST_URL, async ({ request }) => {
    const body = (await request.json()) as { iban: string; bankName: string; currency?: BankAccount['currency'] };
    posts.push({ ...body, key: request.headers.get('Idempotency-Key') });
    const iban = body.iban.replace(/\s+/g, '').toUpperCase();
    if (accounts.some((a) => a.iban === iban)) {
      return HttpResponse.json(
        { error: { code: 'BANK_ACCOUNT_EXISTS', message: T.exists, details: { fields: [{ path: 'iban', code: 'BANK_ACCOUNT_EXISTS', message: T.exists }] } } },
        { status: 409 },
      );
    }
    const created = account(iban, body.bankName, body.currency ?? 'EUR', accounts.length === 0);
    accounts = [...accounts, created];
    return HttpResponse.json(created, { status: 201 });
  }),
  http.patch(ONE_URL, async ({ request, params }) => {
    const body = (await request.json()) as { version: number; bankName?: string; isDefault?: true };
    patches.push(body);
    const before = accounts.find((a) => a.id === params['bankAccountId']);
    if (before === undefined) return HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'Няма такава сметка' } }, { status: 404 });
    if (conflictOnPatch) {
      // К14: a colleague saved first, at 14:05 Sofia time (12:05 UTC).
      const current = { ...before, bankName: 'Банка ДСК, клон Витоша', version: before.version + 1, updatedAt: '2026-11-30T12:05:00.000Z' };
      accounts = accounts.map((a) => (a.id === before.id ? current : a));
      return HttpResponse.json(
        { error: { code: 'VERSION_CONFLICT', message: 'Сметката е променена от друг.', details: { current } } },
        { status: 409 },
      );
    }
    accounts = accounts.map((a) => {
      if (a.id === before.id) return { ...a, ...(body.bankName === undefined ? {} : { bankName: body.bankName }), ...(body.isDefault ? { isDefault: true } : {}), version: a.version + 1 };
      return body.isDefault ? { ...a, isDefault: false } : a;
    });
    return HttpResponse.json(accounts.find((a) => a.id === before.id));
  }),
  http.delete(ONE_URL, ({ params }) => {
    const before = accounts.find((a) => a.id === params['bankAccountId']);
    accounts = accounts.filter((a) => a.id !== params['bankAccountId']);
    const [oldest] = accounts;
    if (before?.isDefault === true && oldest !== undefined) accounts = accounts.map((a) => (a.id === oldest.id ? { ...a, isDefault: true } : a));
    return new HttpResponse(null, { status: 204 });
  }),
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
  accounts = [];
  seq = 0;
  posts.length = 0;
  patches.length = 0;
  forbidden = false;
  conflictOnPatch = false;
});

afterEach(() => {
  server.resetHandlers();
  cleanup();
});

async function openCard(): Promise<HTMLElement> {
  cleanup();
  window.history.replaceState(null, '', `/c/${COMPANY_ID}`);
  vi.resetModules();
  const { App } = await import('../../app/app');
  const app: ReactElement = <App />;
  render(app);
  return waitFor(() => screen.getByRole('region', { name: T.section }), WAIT);
}

async function openAdd(region: HTMLElement): Promise<HTMLElement> {
  fireEvent.click(within(region).getByRole('button', { name: T.add }));
  return waitFor(() => screen.getByRole('dialog', { name: T.newTitle }), WAIT);
}

function typeIban(dialog: HTMLElement, text: string): void {
  const field = within(dialog).getByRole('textbox', { name: T.iban });
  fireEvent.change(field, { target: { value: text } });
  fireEvent.blur(field);
}

function bankField(dialog: HTMLElement): HTMLInputElement {
  const field = within(dialog).getByRole('textbox', { name: T.bank });
  if (!(field instanceof HTMLInputElement)) throw new Error('„Банка“ is not a text field');
  return field;
}

function rowOf(region: HTMLElement, groupedIban: string): HTMLElement {
  const row = within(region).getAllByRole('listitem').find((li) => within(li).queryByText(groupedIban) !== null);
  if (row === undefined) throw new Error(`no row with ${groupedIban}`);
  return row;
}

describe('„Банкови сметки“ on the card of a company', { timeout: 30_000 }, () => {
  test('К1, К18: without accounts the section says „Още няма банкови сметки“; its title has „Добави сметка“ (white with an outline) on the right', async () => {
    const region = await openCard();
    await waitFor(() => within(region).getByText(T.empty), WAIT); // К1
    const heading = within(region).getByRole('heading', { name: T.section }); // К18
    const add = within(region).getByRole('button', { name: T.add }); // К1, К18
    expect(heading.parentElement?.contains(add)).toBe(true); // К18: next to the title
    expect(add.className).toContain('bg-background'); // К18: white
    expect(add.className).toContain('inset-shadow-line'); // К18: with an outline
    expect(add.className).not.toContain('bg-primary');
    expect(region.id).toBe('bank-accounts'); // К18: the anchor the row „Банкови сметки“ of „Още“ (INV-109) leads to
    expect(window.location.pathname).toBe(`/c/${COMPANY_ID}`); // К18: no address of its own
  });

  test('К19: „Добави сметка“ opens „Нова банкова сметка“ with „IBAN“, „Банка“, „Валута“, the orange „Запиши“ and the white „Отказ“', async () => {
    const region = await openCard();
    const dialog = await openAdd(region);
    const labels = [...dialog.querySelectorAll('label')].map((l) => l.textContent);
    expect(labels).toEqual([T.iban, T.bank, T.currency]); // К19: in this order
    const save = within(dialog).getByRole('button', { name: T.save });
    const cancel = within(dialog).getByRole('button', { name: T.cancel });
    expect(save.className).toContain('bg-primary'); // К19: orange
    expect(cancel.className).toContain('inset-shadow-line'); // К19: white with an outline
    expect([...dialog.querySelectorAll('button')].filter((b) => b.className.includes('bg-primary'))).toHaveLength(1); // К19
    expect(within(dialog).getByRole('combobox', { name: T.currency }).textContent).toContain('EUR'); // К3: EUR by default
  });

  test('К19: „Отказ“ and Esc close the dialog without a save', async () => {
    const region = await openCard();
    let dialog = await openAdd(region);
    typeIban(dialog, DSK);
    fireEvent.click(within(dialog).getByRole('button', { name: T.cancel }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    dialog = await openAdd(region);
    typeIban(dialog, DSK);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    expect(posts).toEqual([]);
  });

  test('К2: an IBAN with one digit changed says „Невалиден IBAN“ under the field and „Запиши“ is not active', async () => {
    const region = await openCard();
    const dialog = await openAdd(region);
    typeIban(dialog, 'BG21STSA93000012345679');
    await waitFor(() => within(dialog).getByText(T.invalidIban), WAIT); // К2
    const field = within(dialog).getByRole('textbox', { name: T.iban });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(within(dialog).getByRole('button', { name: T.save })).toHaveProperty('disabled', true); // К2
  });

  test('К3: BG21STSA93000012345678, and the same typed with spaces and small letters, fills „Банка“ with „Банка ДСК“', async () => {
    const region = await openCard();
    const dialog = await openAdd(region);
    typeIban(dialog, DSK);
    await waitFor(() => expect(bankField(dialog).value).toBe('Банка ДСК'), WAIT); // К3
    typeIban(dialog, 'de89 3704 0044 0532 0130 00');
    await waitFor(() => expect(bankField(dialog).value).toBe(''), WAIT); // К11: the bank it filled goes with the IBAN
    typeIban(dialog, 'bg21 stsa 9300 0012 3456 78');
    await waitFor(() => expect(bankField(dialog).value).toBe('Банка ДСК'), WAIT); // К3
    expect(within(dialog).queryByText(T.invalidIban)).toBeNull();
  });

  test('К11: a foreign IBAN and an unknown code of a bank pass with „Банка“ empty; an empty „Банка“ is „Задължително поле“', async () => {
    const region = await openCard();
    const dialog = await openAdd(region);
    for (const iban of ['DE89370400440532013000', 'BG50XXXX12340012345678']) {
      typeIban(dialog, iban);
      await waitFor(() => expect(within(dialog).queryByText(T.invalidIban)).toBeNull(), WAIT); // К11
      expect(bankField(dialog).value).toBe(''); // К11
    }
    fireEvent.click(within(dialog).getByRole('button', { name: T.save }));
    await waitFor(() => within(dialog).getAllByText(T.required), WAIT); // К11, К19: under the field, the dialog stays
    expect(bankField(dialog).getAttribute('aria-invalid')).toBe('true');
    expect(posts).toEqual([]);
    fireEvent.change(bankField(dialog), { target: { value: 'Банка Тест' } });
    fireEvent.click(within(dialog).getByRole('button', { name: T.save }));
    await waitFor(() => expect(posts).toHaveLength(1), WAIT);
    expect(posts[0]).toMatchObject({ iban: 'BG50XXXX12340012345678', bankName: 'Банка Тест', currency: 'EUR' });
  });

  test('К4, К20, К21: the first account is saved with one key, the dialog closes, the toast says so and the row is the default', async () => {
    const region = await openCard();
    const dialog = await openAdd(region);
    typeIban(dialog, 'bg21 stsa 9300 0012 3456 78');
    await waitFor(() => expect(bankField(dialog).value).toBe('Банка ДСК'), WAIT);
    const save = within(dialog).getByRole('button', { name: T.save });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => screen.getByText(T.added), WAIT); // К21
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT); // К21: the dialog closes
    expect(new Set(posts.map((p) => (p as { key: string }).key)).size).toBe(1); // К13: one intent, one key
    const row = await waitFor(() => rowOf(region, 'BG21 STSA 9300 0012 3456 78'), WAIT); // К20: in groups of four
    expect(within(row).getByText('Банка ДСК · EUR')).toBeTruthy(); // К4, К20
    expect(within(row).getByText(T.isDefault)).toBeTruthy(); // К4, К20: the chip
    expect(within(row).queryByRole('button', { name: T.makeDefault })).toBeNull(); // К20: not on the default
    expect(within(row).getByRole('button', { name: T.edit })).toBeTruthy(); // К20
    expect(within(row).getByRole('button', { name: T.remove })).toBeTruthy(); // К20
    expect(window.location.pathname).toBe(`/c/${COMPANY_ID}`); // К21: I stay in the section
  });

  test('К7: an IBAN already in the company says „Тази сметка вече е добавена“ under the field; the dialog stays', async () => {
    accounts = [account(DSK, 'Банка ДСК', 'EUR', true)];
    const region = await openCard();
    const dialog = await openAdd(region);
    typeIban(dialog, DSK);
    await waitFor(() => expect(bankField(dialog).value).toBe('Банка ДСК'), WAIT);
    fireEvent.click(within(dialog).getByRole('button', { name: T.save }));
    await waitFor(() => within(dialog).getAllByText(T.exists), WAIT); // К7
    expect(within(dialog).getByRole('textbox', { name: T.iban }).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('dialog', { name: T.newTitle })).toBeTruthy();
  });

  test('К6, К21: „Направи по подразбиране“ moves the chip and says „BG44 UNCR …5678 е сметката по подразбиране.“', async () => {
    accounts = [account(DSK, 'Банка ДСК', 'EUR', true), account(UNICREDIT, 'УниКредит Булбанк', 'USD', false)];
    const region = await openCard();
    const second = await waitFor(() => rowOf(region, 'BG44 UNCR 7000 1512 3456 78'), WAIT);
    expect(within(second).getByText('УниКредит Булбанк · USD')).toBeTruthy();
    fireEvent.click(within(second).getByRole('button', { name: T.makeDefault }));
    await waitFor(() => screen.getByText(T.nowDefault), WAIT); // К21
    expect(patches).toEqual([{ isDefault: true, version: 1 }]);
    await waitFor(() => expect(within(rowOf(region, 'BG44 UNCR 7000 1512 3456 78')).queryByText(T.isDefault)).not.toBeNull(), WAIT);
    expect(within(rowOf(region, 'BG21 STSA 9300 0012 3456 78')).queryByText(T.isDefault)).toBeNull(); // К6
  });

  test('К9, К20, К21: „Промени“ opens „Банкова сметка“ with IBAN and currency read only; a new bank says „Промените са записани.“', async () => {
    accounts = [account(DSK, 'Банка ДСК', 'EUR', true)];
    const region = await openCard();
    const row = await waitFor(() => rowOf(region, 'BG21 STSA 9300 0012 3456 78'), WAIT);
    fireEvent.click(within(row).getByRole('button', { name: T.edit }));
    const dialog = await waitFor(() => screen.getByRole('dialog', { name: T.editTitle }), WAIT); // К20
    const iban = within(dialog).getByRole('textbox', { name: T.iban });
    const currency = within(dialog).getByRole('textbox', { name: T.currency });
    expect(iban).toHaveProperty('readOnly', true); // К9
    expect(iban).toHaveProperty('value', 'BG21 STSA 9300 0012 3456 78');
    expect(currency).toHaveProperty('readOnly', true); // К9
    expect(currency).toHaveProperty('value', 'EUR');
    expect(bankField(dialog).readOnly).toBe(false); // К20: only „Банка“ changes
    fireEvent.change(bankField(dialog), { target: { value: 'Банка ДСК ЕАД' } });
    fireEvent.click(within(dialog).getByRole('button', { name: T.save }));
    await waitFor(() => screen.getByText(T.saved), WAIT); // К21
    expect(patches).toEqual([{ bankName: 'Банка ДСК ЕАД', version: 1 }]); // only the bank goes (К9)
    await waitFor(() => within(rowOf(region, 'BG21 STSA 9300 0012 3456 78')).getByText('Банка ДСК ЕАД · EUR'), WAIT);
  });

  test('К14: a colleague saved first: the dialog says „Сметката е променена от Мария Тестова в 14:05. Твоите промени не са записани.“', async () => {
    accounts = [account(DSK, 'Банка ДСК', 'EUR', true)];
    conflictOnPatch = true;
    const region = await openCard();
    const row = await waitFor(() => rowOf(region, 'BG21 STSA 9300 0012 3456 78'), WAIT);
    fireEvent.click(within(row).getByRole('button', { name: T.edit }));
    const dialog = await waitFor(() => screen.getByRole('dialog', { name: T.editTitle }), WAIT);
    fireEvent.change(bankField(dialog), { target: { value: 'Банка ДСК, моята' } });
    fireEvent.click(within(dialog).getByRole('button', { name: T.save }));
    await waitFor(() => screen.getByText(T.conflict), WAIT); // К14
    expect(accounts[0]?.bankName).toBe('Банка ДСК, клон Витоша'); // К14: his change is not lost
  });

  test('К10, К20, К21: „Махни“ asks „Да махна ли сметката BG21 STSA …5678? …“ with „Махни“ and „Отказ“; the oldest becomes the default', async () => {
    accounts = [account(DSK, 'Банка ДСК', 'EUR', true), account(UNICREDIT, 'УниКредит Булбанк', 'USD', false)];
    const region = await openCard();
    const row = await waitFor(() => rowOf(region, 'BG21 STSA 9300 0012 3456 78'), WAIT);
    fireEvent.click(within(row).getByRole('button', { name: T.remove }));
    const confirm = await waitFor(() => screen.getByRole('dialog', { name: T.confirm }), WAIT); // К10
    expect(within(confirm).getByText(T.confirmDetail)).toBeTruthy(); // К10
    expect(within(confirm).getByRole('button', { name: T.cancel })).toBeTruthy(); // К20
    await act(async () => {
      fireEvent.click(within(confirm).getByRole('button', { name: T.remove }));
    });
    await waitFor(() => screen.getByText(T.removed), WAIT); // К21
    await waitFor(() => expect(within(region).queryByText('BG21 STSA 9300 0012 3456 78')).toBeNull(), WAIT);
    expect(within(rowOf(region, 'BG44 UNCR 7000 1512 3456 78')).getByText(T.isDefault)).toBeTruthy(); // К10
    expect(window.location.pathname).toBe(`/c/${COMPANY_ID}`); // К21
  });

  // INV-220 (ADR-001 §13): a refresh in the background that fails keeps the list already shown.
  test('INV-220 К3: a failed refresh of the list keeps the accounts on the screen, without „Банковите сметки не се заредиха“', async () => {
    accounts = [account(DSK, 'Банка ДСК', 'EUR', true)];
    const region = await openCard();
    await waitFor(() => rowOf(region, 'BG21 STSA 9300 0012 3456 78'), WAIT);
    let asked = 0;
    server.use(
      http.get(LIST_URL, () => {
        asked += 1;
        return HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 });
      }),
    );
    const { queryClient } = await import('../../services/query-client');
    await act(async () => {
      await queryClient.invalidateQueries();
    });
    await waitFor(() => expect(asked).toBeGreaterThan(0), WAIT);
    expect(rowOf(region, 'BG21 STSA 9300 0012 3456 78')).toBeTruthy();
    expect(within(region).queryByText('Банковите сметки не се заредиха')).toBeNull();
  });

  test('К15: without an access to the company the card says „Нямаш достъп до тази фирма“ and shows no bank account', async () => {
    forbidden = true;
    accounts = [account(DSK, 'Банка ДСК', 'EUR', true)];
    cleanup();
    window.history.replaceState(null, '', `/c/${COMPANY_ID}`);
    vi.resetModules();
    const { App } = await import('../../app/app');
    render(<App />);
    await waitFor(() => screen.getByText(T.noAccess), WAIT); // К15
    expect(screen.queryByRole('region', { name: T.section })).toBeNull();
    expect(screen.queryByText('BG21 STSA 9300 0012 3456 78')).toBeNull();
  });
});
