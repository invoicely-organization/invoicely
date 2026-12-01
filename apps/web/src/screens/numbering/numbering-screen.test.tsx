// @vitest-environment jsdom
// INV-161: "UI: номерация — началният номер се задава веднъж". This file: the screen of К1–К8 and К10, the whole app
// (App) rendered in jsdom at /c/{companyId}/numbering, with the api answered by MSW per the contract of INV-160
// (packages/shared/src/api/sequences.ts). К9 (StartNumberNotice) is in features/sequence-start/start-number-notice.test.tsx;
// К11 (keyboard and axe in a browser) in e2e/numbering-browser.test.mjs; К12 and К13 in e2e/numbering-rules.test.mjs.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - the route /c/$companyId/numbering exists under the logged-in part of the app (routes/, `appRoute`) and shows
//   `screens/numbering`; the login is replaced here: `hasSession` of shared/auth answers true, `accessToken` null;
// - each sequence is a section named after its label (a <section> or role "group" with aria-labelledby/aria-label =
//   "Фактури и известия", "Протоколи по чл. 117" or "Отчети за продажби");
// - in a sequence without a start number: one text field (role "textbox"), prefilled with suggestedStartNumber, and the
//   button "Задай"; the error under the field is tied to it with aria-describedby (ADR-001 §16);
// - the dialog has role "dialog" or "alertdialog" (ConfirmDialog of INV-111) with the buttons "Задай" and "Откажи";
// - a message of the api (К5) may be anywhere on the page, a toast included (the Toaster of App).
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../shared/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../shared/auth')>();
  return {
    ...actual,
    hasSession: async () => true,
    accessToken: async () => null,
    sessionEmail: async () => 'elitsa.marinova@kantora-stoyanovi.test',
  };
});

// An address nobody really reaches: MSW answers it.
const API_URL = 'https://api-probe161.invoicely-test.example.bg';

// A made-up company (UUID v7, ADR-002 §8) and the made-up accountant of a made-up workspace.
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e61';
const ME = {
  id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e01',
  email: 'elitsa.marinova@kantora-stoyanovi.test',
  fullName: 'Елица Маринова',
  workspaces: [{ id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e02', name: 'Счетоводна кантора Стоянови', role: 'workspace_owner' }],
};

// Texts of the task, exactly as written there.
const T = {
  invoice: 'Фактури и известия', // "Какво правим", the table of the sequences: invoice
  protocol: 'Протоколи по чл. 117', // protocol_117
  salesReport: 'Отчети за продажби', // sales_report
  notSet: 'Началният номер не е зададен', // К1; the table of the states
  set: 'Задай', // К1, К3
  cancel: 'Откажи', // К3
  retry: 'Опитай пак', // К1
  explanation:
    'Ако фирмата е издавала документи в друг софтуер, въведи следващия номер след последния издаден там. Началният номер се задава веднъж.', // "Какво правим"
  invalid: 'Номерът е от 1 до 10 цифри и е по-голям от 0', // К2
  dialogFirst: 'Началният номер се задава веднъж и после не се сменя.', // К3
  dialogSecond: 'Първият документ ще е 0000000150.', // К3
  next150: 'Следващ номер: 0000000150', // К4; the table of the states
  setOn: 'Зададен на 01.12.2026', // К4; the table of the states
  alreadySet: 'Началният номер вече е зададен на 01.12.2026 и не се сменя', // К5
  tooLow: 'Началният номер трябва да е по-голям от 0000000151', // К6
  lastIssued: 'Последен издаден: 0000000151', // К7
  next152: 'Следващ номер: 0000000152', // К7
  forbidden: 'Нямаш достъп до тази фирма', // К10; ADR-001 §11
};

const WAIT = { timeout: 5_000 };

// ---------------------------------------------------------------------------------------------------------------
// The fake api: GET /me, GET /sequences and PATCH /sequences/{kind} (INV-160).

type Kind = 'invoice' | 'protocol_117' | 'sales_report';

interface Sequence {
  kind: Kind;
  startNumberSetAt: string | null;
  lastNumber: string | null;
  nextNumber: string | null;
  suggestedStartNumber: string | null;
  version: number;
}

interface PatchCall {
  kind: string;
  body: unknown;
}

const SET_AT = '2026-12-01T08:05:00Z'; // the moment of the mock of INV-160; in Sofia 01.12.2026, 10:05

// К1: a company with no number set; the suggestion is "0000000001". The version of invoice is a made-up 4, so К4 sees
// that the screen sends the version the GET gave, not a constant.
function unset(kind: Kind, version = 1): Sequence {
  return { kind, startNumberSetAt: null, lastNumber: null, nextNumber: null, suggestedStartNumber: '0000000001', version };
}

function freshSequences(): Sequence[] {
  return [unset('invoice', 4), unset('protocol_117'), unset('sales_report')];
}

const state = {
  sequences: freshSequences(),
  gets: 0,
  patches: [] as PatchCall[],
  getAnswer: undefined as (() => Response | Promise<Response>) | undefined, // overrides the GET of the sequences
  patchAnswer: undefined as ((kind: string, body: unknown) => Response | Promise<Response>) | undefined,
  patchDelayMs: 0,
};

function resetState(): void {
  state.sequences = freshSequences();
  state.gets = 0;
  state.patches = [];
  state.getAnswer = undefined;
  state.patchAnswer = undefined;
  state.patchDelayMs = 0;
}

function apiError(status: number, code: string, message: string) {
  return HttpResponse.json({ error: { code, message } }, { status });
}

function startNumberOf(body: unknown): string {
  return body !== null && typeof body === 'object' && 'startNumber' in body ? String(body.startNumber) : '';
}

const server = setupServer(
  http.get(`${API_URL}/api/v1/me`, () => HttpResponse.json(ME)),
  http.get(`${API_URL}/api/v1/companies/:companyId/sequences`, async ({ params }) => {
    state.gets += 1;
    if (params['companyId'] !== COMPANY_ID) return apiError(403, 'FORBIDDEN', 'Нямаш достъп');
    if (state.getAnswer) return state.getAnswer();
    return HttpResponse.json({ items: state.sequences, nextCursor: null });
  }),
  http.patch(`${API_URL}/api/v1/companies/:companyId/sequences/:kind`, async ({ params, request }) => {
    const kind = String(params['kind']);
    const body: unknown = await request.json().catch(() => null);
    state.patches.push({ kind, body });
    if (state.patchDelayMs > 0) await new Promise((done) => setTimeout(done, state.patchDelayMs));
    if (state.patchAnswer) return state.patchAnswer(kind, body);
    const current = state.sequences.find((s) => s.kind === kind);
    if (!current) return apiError(400, 'VALIDATION_FAILED', 'Има грешки във формата');
    // The fake server as the contract of INV-160 says: the next number is the start number with 10 digits.
    const updated: Sequence = {
      ...current,
      startNumberSetAt: SET_AT,
      nextNumber: startNumberOf(body).padStart(10, '0'),
      suggestedStartNumber: null,
      version: current.version + 1,
    };
    state.sequences = state.sequences.map((s) => (s.kind === kind ? updated : s));
    return HttpResponse.json(updated);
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
  resetState();
});

afterEach(() => {
  cleanup();
});

// A fresh app at the address of the screen: new modules (router, cache).
async function openScreen(companyId = COMPANY_ID): Promise<void> {
  cleanup();
  window.history.replaceState(null, '', `/c/${companyId}/numbering`);
  vi.resetModules();
  const { App } = await import('../../app/app');
  const app: ReactElement = <App />;
  render(app);
}

// ---------------------------------------------------------------------------------------------------------------
// Helpers

// Spaces do not matter: "Следващ номер:" and "0000000150" may be two elements.
const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, '');

function row(label: string): HTMLElement {
  const found =
    screen.queryByRole('region', { name: label, hidden: true }) ?? screen.queryByRole('group', { name: label, hidden: true });
  if (!found) throw new Error(`no section named "${label}" on the screen`);
  return found;
}

async function rowsLoaded(): Promise<void> {
  await waitFor(() => {
    row(T.invoice);
    row(T.protocol);
    row(T.salesReport);
  }, WAIT);
}

function shows(el: HTMLElement, text: string): boolean {
  return squash(el.textContent).includes(squash(text));
}

function fieldOf(label: string): HTMLInputElement | null {
  const input = row(label).querySelector('input');
  return input instanceof HTMLInputElement ? input : null;
}

function inputOf(label: string): HTMLInputElement {
  const input = fieldOf(label);
  if (!input) throw new Error(`no field in "${label}"`);
  return input;
}

function setButtonOf(label: string): HTMLElement | null {
  return within(row(label)).queryAllByRole('button', { name: T.set, hidden: true })[0] ?? null;
}

function describedText(el: HTMLElement): string {
  const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
}

const openDialog = () => screen.queryByRole('alertdialog') ?? screen.queryByRole('dialog');

function dialog(): HTMLElement {
  const d = openDialog();
  if (!d) throw new Error('no dialog');
  return d;
}

async function typeAndSet(label: string, value: string): Promise<void> {
  fireEvent.change(inputOf(label), { target: { value } });
  const button = setButtonOf(label);
  if (!button) throw new Error(`no button "${T.set}" in "${label}"`);
  await act(async () => {
    fireEvent.click(button);
  });
}

async function confirmInDialog(times = 1): Promise<void> {
  const box = await waitFor(dialog, WAIT);
  const action = within(box).getByRole('button', { name: T.set });
  await act(async () => {
    for (let i = 0; i < times; i++) fireEvent.click(action);
  });
}

async function rowShowsSet(label: string, texts: readonly string[]): Promise<void> {
  await waitFor(() => {
    for (const t of texts) expect(shows(row(label), t), `"${label}" shows "${t}"`).toBe(true);
  }, WAIT);
  expect(fieldOf(label), `"${label}" has no field`).toBeNull(); // К4: "без поле"
  expect(setButtonOf(label), `"${label}" has no button "${T.set}"`).toBeNull(); // К4: "и бутон"
}

// ---------------------------------------------------------------------------------------------------------------

describe('INV-161: the screen "Номерация" at /c/{companyId}/numbering', { timeout: 30_000 }, () => {
  // К1 -----------------------------------------------------------------------------------------------------------
  test('К1: with no numbers set, the three sequences with their labels, each "Началният номер не е зададен" with a field of "0000000001"', async () => {
    await openScreen();
    await rowsLoaded();
    for (const label of [T.invoice, T.protocol, T.salesReport]) {
      expect(shows(row(label), T.notSet), `"${label}" shows "${T.notSet}"`).toBe(true); // К1
      expect(inputOf(label).value).toBe('0000000001'); // К1: поле с „0000000001“
      expect(setButtonOf(label), `"${label}" has "${T.set}"`).not.toBeNull(); // the table of the states: бутон „Задай“
    }
  });

  test('К1: while the sequences load, a skeleton', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    state.getAnswer = async () => {
      await gate;
      return HttpResponse.json({ items: state.sequences, nextCursor: null });
    };
    await openScreen();
    // К1 "Докато зарежда, виждам скелет"; ADR-001 §13: shown after 200 ms.
    await waitFor(() => expect(document.querySelector('[data-slot="skeleton"], [aria-busy="true"]')).not.toBeNull(), WAIT);
    expect(screen.queryByText(T.notSet)).toBeNull();
    release();
    await rowsLoaded();
  });

  test('К1: when the sequences do not load, "Опитай пак", and it loads them again', async () => {
    let failures = 1;
    state.getAnswer = () => {
      if (failures > 0) {
        failures -= 1;
        return apiError(500, 'INTERNAL_ERROR', 'Сървърът не отговори както трябва. Опитай пак.');
      }
      return HttpResponse.json({ items: state.sequences, nextCursor: null });
    };
    await openScreen();
    const retry = await waitFor(() => screen.getByRole('button', { name: T.retry }), WAIT); // К1: при грешка „Опитай пак“
    await act(async () => {
      fireEvent.click(retry);
    });
    await rowsLoaded(); // ADR-001 §13: "Опитай пак" loads again
    expect(shows(row(T.invoice), T.notSet)).toBe(true);
  });

  // "Готово е, когато": "екранът има тест за четирите състояния" (ADR-001 §13: loading, empty, error, data). The task
  // gives no text for the empty state, so only its shape is checked: no row, no field, no "Задай", not loading, no error,
  // and a message of the screen besides its explanation.
  test('States: the empty state, when the api answers no sequences', async () => {
    state.getAnswer = () => HttpResponse.json({ items: [], nextCursor: null });
    await openScreen();
    await waitFor(() => expect(state.gets).toBeGreaterThan(0), WAIT);
    await waitFor(() => expect(document.querySelector('[aria-busy="true"], [data-slot="skeleton"]')).toBeNull(), WAIT);
    const main = screen.getByRole('main');
    await waitFor(() => {
      const rest = squash(main.textContent).replace(squash(T.explanation), '');
      expect(rest.length, 'the empty state shows a message').toBeGreaterThan(0); // ADR-001 §13: PageState with `empty`
    }, WAIT);
    for (const label of [T.invoice, T.protocol, T.salesReport]) {
      expect(screen.queryByRole('region', { name: label }) ?? screen.queryByRole('group', { name: label })).toBeNull();
    }
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: T.set })).toBeNull();
    expect(screen.queryByRole('button', { name: T.retry })).toBeNull(); // not the error state
    expect(screen.queryByText(T.notSet)).toBeNull();
  });

  test('"Какво правим": the explanation stands above the sequences', async () => {
    await openScreen();
    await rowsLoaded();
    expect(squash(document.body.textContent)).toContain(squash(T.explanation)); // "Какво правим"
  });

  // К2 -----------------------------------------------------------------------------------------------------------
  for (const value of ['0', '12345678901', '15а']) {
    test(`К2: "${value}" and "Задай" show "Номерът е от 1 до 10 цифри и е по-голям от 0" under the field and send nothing`, async () => {
      await openScreen();
      await rowsLoaded();
      await typeAndSet(T.invoice, value); // К2
      await waitFor(() => expect(describedText(inputOf(T.invoice))).toContain(T.invalid), WAIT); // К2: под полето
      expect(openDialog()).toBeNull(); // К2: no dialog either
      expect(state.patches).toHaveLength(0); // К2: нищо не се праща
    });
  }

  // К3 -----------------------------------------------------------------------------------------------------------
  test('К3: "150" and "Задай" open the dialog "Началният номер се задава веднъж и после не се сменя. Първият документ ще е 0000000150." with "Задай" and "Откажи"', async () => {
    await openScreen();
    await rowsLoaded();
    await typeAndSet(T.invoice, '150'); // К3
    const box = await waitFor(dialog, WAIT);
    expect(shows(box, T.dialogFirst)).toBe(true); // К3
    expect(shows(box, T.dialogSecond)).toBe(true); // К3; Agent notes: "150" padded with zeros on the left
    expect(within(box).getByRole('button', { name: T.set })).toBeTruthy(); // К3: „Задай“
    expect(within(box).getByRole('button', { name: T.cancel })).toBeTruthy(); // К3: „Откажи“
    expect(state.patches).toHaveLength(0); // nothing is sent before the confirmation
  });

  test('К3: "Откажи" closes the dialog without a request', async () => {
    await openScreen();
    await rowsLoaded();
    await typeAndSet(T.invoice, '150');
    const box = await waitFor(dialog, WAIT);
    await act(async () => {
      fireEvent.click(within(box).getByRole('button', { name: T.cancel }));
    });
    await waitFor(() => expect(openDialog()).toBeNull(), WAIT); // К3: „Откажи“ затваря
    await new Promise((done) => setTimeout(done, 300));
    expect(state.patches).toHaveLength(0); // К3: без заявка
    expect(shows(row(T.invoice), T.notSet)).toBe(true);
  });

  test('К3: Esc closes the dialog without a request', async () => {
    await openScreen();
    await rowsLoaded();
    await typeAndSet(T.invoice, '150');
    const box = await waitFor(dialog, WAIT);
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? box, { key: 'Escape', code: 'Escape' });
    });
    await waitFor(() => expect(openDialog()).toBeNull(), WAIT); // К3: Esc затваря
    await new Promise((done) => setTimeout(done, 300));
    expect(state.patches).toHaveLength(0); // К3: без заявка
  });

  // К4 -----------------------------------------------------------------------------------------------------------
  test('К4: the confirmation sends PATCH /sequences/invoice with startNumber "150" and the version; the row shows "Следващ номер: 0000000150" and "Зададен на 01.12.2026" without field and button', async () => {
    await openScreen();
    await rowsLoaded();
    await typeAndSet(T.invoice, '150');
    await confirmInDialog();
    await rowShowsSet(T.invoice, [T.next150, T.setOn]); // К4
    expect(state.patches).toHaveLength(1);
    expect(state.patches[0]?.kind).toBe('invoice'); // К4: PATCH /sequences/invoice
    expect(state.patches[0]?.body).toEqual({ startNumber: '150', version: 4 }); // К4: startNumber „150“ и version (of the GET)
  });

  test('К4: a double click on "Задай" in the dialog sends one request', async () => {
    state.patchDelayMs = 400;
    await openScreen();
    await rowsLoaded();
    await typeAndSet(T.invoice, '150');
    await confirmInDialog(2); // К4: двоен клик
    await rowShowsSet(T.invoice, [T.next150]);
    await new Promise((done) => setTimeout(done, 500));
    expect(state.patches).toHaveLength(1); // К4: една заявка
  });

  // К5 -----------------------------------------------------------------------------------------------------------
  test('К5: 409 START_NUMBER_ALREADY_SET shows "Началният номер вече е зададен на 01.12.2026 и не се сменя" and reloads the row with its real state', async () => {
    state.patchAnswer = () => {
      // Someone else set 150 meanwhile: the next GET answers the real state.
      state.sequences = state.sequences.map((s) =>
        s.kind === 'invoice'
          ? { ...s, startNumberSetAt: SET_AT, nextNumber: '0000000150', suggestedStartNumber: null, version: s.version + 1 }
          : s,
      );
      return apiError(409, 'START_NUMBER_ALREADY_SET', T.alreadySet); // INV-160: startNumberAlreadySetMessage("01.12.2026")
    };
    await openScreen();
    await rowsLoaded();
    const getsBefore = state.gets;
    await typeAndSet(T.invoice, '200');
    await confirmInDialog();
    await waitFor(() => expect(squash(document.body.textContent)).toContain(squash(T.alreadySet)), WAIT); // К5
    await rowShowsSet(T.invoice, [T.next150, T.setOn]); // К5: редът се презарежда с истинското състояние
    expect(state.gets).toBeGreaterThan(getsBefore); // К5: презарежда (a new GET)
  });

  // К6 -----------------------------------------------------------------------------------------------------------
  test('К6: 422 START_NUMBER_TOO_LOW shows "Началният номер трябва да е по-голям от 0000000151" under the field and keeps what was typed', async () => {
    state.patchAnswer = () => apiError(422, 'START_NUMBER_TOO_LOW', T.tooLow); // INV-160: startNumberTooLowMessage("0000000151")
    await openScreen();
    await rowsLoaded();
    await typeAndSet(T.invoice, '150');
    await confirmInDialog();
    await waitFor(() => expect(describedText(inputOf(T.invoice))).toContain(T.tooLow), WAIT); // К6: под полето
    expect(inputOf(T.invoice).value).toBe('150'); // К6: въведеното остава
  });

  // К7 -----------------------------------------------------------------------------------------------------------
  test('К7: a sequence with lastNumber "0000000151" shows "Последен издаден: 0000000151" and "Следващ номер: 0000000152"', async () => {
    state.sequences = [
      { kind: 'invoice', startNumberSetAt: SET_AT, lastNumber: '0000000151', nextNumber: '0000000152', suggestedStartNumber: null, version: 7 },
      unset('protocol_117'),
      unset('sales_report'),
    ];
    await openScreen();
    await rowsLoaded();
    // К7; the table of the states: "има издадени документи" also shows "Зададен на 01.12.2026", without field and button.
    await rowShowsSet(T.invoice, [T.lastIssued, T.next152, T.setOn]);
  });

  test('States: set and nothing issued shows "Следващ номер: 0000000150" and "Зададен на 01.12.2026", the day in Bulgaria', async () => {
    state.sequences = [
      // 22:30 UTC on 30.11.2026 is 00:30 on 01.12.2026 in Sofia (UTC+2): Agent notes "час в България".
      { kind: 'invoice', startNumberSetAt: '2026-11-30T22:30:00Z', lastNumber: null, nextNumber: '0000000150', suggestedStartNumber: null, version: 2 },
      unset('protocol_117'),
      unset('sales_report'),
    ];
    await openScreen();
    await rowsLoaded();
    await rowShowsSet(T.invoice, [T.next150, T.setOn]); // the table of the states: "зададен, още нищо не е издадено"
    expect(shows(row(T.invoice), 'Последен издаден')).toBe(false); // nothing is issued yet
    expect(shows(row(T.invoice), T.notSet)).toBe(false);
  });

  // К8 -----------------------------------------------------------------------------------------------------------
  test('К8: after the number of "Фактури и известия" is set, the other two stay "Началният номер не е зададен"', async () => {
    await openScreen();
    await rowsLoaded();
    await typeAndSet(T.invoice, '150');
    await confirmInDialog();
    await rowShowsSet(T.invoice, [T.next150]);
    for (const label of [T.protocol, T.salesReport]) {
      expect(shows(row(label), T.notSet), `"${label}" shows "${T.notSet}"`).toBe(true); // К8
      expect(inputOf(label).value).toBe('0000000001'); // К8: still the field with the suggestion
      expect(setButtonOf(label)).not.toBeNull();
    }
  });

  // К10 ----------------------------------------------------------------------------------------------------------
  test('К10: 403 shows "Нямаш достъп до тази фирма"', async () => {
    state.getAnswer = () => apiError(403, 'FORBIDDEN', 'Нямаш достъп');
    await openScreen();
    await waitFor(() => expect(squash(document.body.textContent)).toContain(squash(T.forbidden)), WAIT); // К10
    expect(screen.queryByText(T.notSet)).toBeNull();
  });
});
