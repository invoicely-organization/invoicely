// @vitest-environment jsdom
// INV-222 К7: the screens „Екип“ and „Данни на фирмата“ call the routes of the first stage through the generated client,
// and the places that refresh the cache after a write use its keys: an invitation is in the list right after the
// answer, a finding marked „Наред е“ is gone right after the answer, with no reload. The whole app (App) is rendered in
// jsdom; MSW answers the api of this test. The same against the real api: e2e/scenarios/inv85-ekip.spec.ts and
// inv84-proverki.spec.ts.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../shared/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../shared/auth')>();
  return {
    ...actual,
    hasSession: async () => true,
    accessToken: async () => null,
    sessionEmail: async () => 'maria@kantora-a.test',
  };
});

// An address nobody really reaches: MSW answers it.
const API_URL = 'https://api-probe222.invoicely-test.example.bg';
const WORKSPACE_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e02';
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e22';
const ME = {
  id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e01',
  email: 'maria@kantora-a.test',
  fullName: 'Мария Тестова',
  workspaces: [{ id: WORKSPACE_ID, name: 'Кантора А', role: 'workspace_owner' }],
};
const COMPANY = {
  id: COMPANY_ID,
  workspaceId: WORKSPACE_ID,
  eik: '203456783',
  name: 'Фирма Б ООД',
  vatNumber: null,
  vatRegisteredFrom: null,
  street: 'бул. „Примерен“',
  streetNo: '25',
  city: null,
  postalCode: null,
  region: 'Пловдив',
  country: 'BG',
  phone: null,
  email: null,
  hasEmployees: true,
  startDate: '2026-11-01',
  registeredOn: null,
  startDateLocked: false,
  version: 1,
  role: 'accountant',
  updatedAt: '2026-11-30T08:00:00.000Z',
  updatedBy: { id: ME.id, fullName: ME.fullName },
};
const FINDING = {
  id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e23',
  checkCode: 'company.missing-invoice-data',
  severity: 'warning',
  source: 'rule',
  status: 'open',
  message: 'Липсват данни за фактура: град, пощенски код',
  details: { missing: ['city', 'postalCode'] },
  entityType: 'company',
  entityId: COMPANY_ID,
  period: null,
  version: 1,
  createdAt: '2026-11-30T08:00:00.000Z',
  updatedAt: '2026-11-30T08:00:00.000Z',
};
const KOLEGA = 'georgi@kantora-a.test';

// The first render of the whole app imports the lazy screens; under the full parallel run it takes seconds.
const WAIT = { timeout: 10_000 };
// Shorter than the 10 s after which the card asks for the findings again by itself.
const AT_ONCE = { timeout: 4_000 };

// What the made-up api holds and what it was asked.
let invitations: Record<string, unknown>[] = [];
let findings: Record<string, unknown>[] = [];
const asked: string[] = [];
const sent: { path: string; key: string | null; body: unknown }[] = [];

const server = setupServer(
  http.get(`${API_URL}/api/v1/me`, () => HttpResponse.json(ME)),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/members`, () =>
    HttpResponse.json({
      items: [{ userId: ME.id, fullName: ME.fullName, email: ME.email, role: 'workspace_owner', isCreator: true, canRemove: false }],
    }),
  ),
  http.get(`${API_URL}/api/v1/workspaces/:workspaceId/invitations`, () => {
    asked.push('invitations');
    return HttpResponse.json({ items: invitations });
  }),
  http.post(`${API_URL}/api/v1/workspaces/:workspaceId/invitations`, async ({ request }) => {
    const body = (await request.json()) as { email: string };
    sent.push({ path: new URL(request.url).pathname, key: request.headers.get('idempotency-key'), body });
    const created = { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e24', email: body.email, role: 'accountant', expiresAt: '2026-12-07T08:00:00.000Z' };
    invitations = [created];
    return HttpResponse.json({ ...created, link: 'https://app.invoicely-test.example.bg/invitations/probe' }, { status: 201 });
  }),
  http.get(`${API_URL}/api/v1/companies/:companyId`, () => HttpResponse.json(COMPANY)),
  http.get(`${API_URL}/api/v1/companies/:companyId/findings`, () => {
    asked.push('findings');
    return HttpResponse.json({ items: findings, nextCursor: null });
  }),
  http.post(`${API_URL}/api/v1/companies/:companyId/findings/:findingId/dismiss`, async ({ request }) => {
    sent.push({ path: new URL(request.url).pathname, key: request.headers.get('idempotency-key'), body: await request.json() });
    findings = [];
    return HttpResponse.json({ ...FINDING, status: 'dismissed', version: 2 });
  }),
  http.get(`${API_URL}/api/v1/companies/:companyId/bank-accounts`, () => HttpResponse.json({ items: [], nextCursor: null })),
  http.get(`${API_URL}/api/v1/companies/:companyId/transfers`, () => HttpResponse.json({ items: [], nextCursor: null })),
);

beforeAll(() => {
  vi.stubEnv('VITE_API_URL', API_URL);
  server.listen({ onUnhandledRequest: 'bypass' });
});

afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  invitations = [];
  findings = [FINDING];
  asked.length = 0;
  sent.length = 0;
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
  const { App } = await import('./app');
  const app: ReactElement = <App />;
  render(app);
}

describe('INV-222 К7: the list follows a write right after the answer', { timeout: 30_000 }, () => {
  test('К7: an invitation made on „Екип“ is in „Чакащи покани“ right after the answer, with no reload', async () => {
    await open('/workspace/team');
    await waitFor(() => screen.getByText('Няма чакащи покани'), WAIT);
    const before = asked.filter((a) => a === 'invitations').length;

    fireEvent.change(screen.getByRole('textbox', { name: 'Имейл' }), { target: { value: KOLEGA } });
    fireEvent.click(screen.getByRole('button', { name: 'Покани' }));

    // К7: "поканата се показва в списъка веднага след отговора"
    const pending = await waitFor(() => {
      const list = screen.getByRole('region', { name: 'Чакащи покани' });
      within(list).getByText(KOLEGA);
      return list;
    }, AT_ONCE);
    expect(within(pending).getByRole('button', { name: /Отмени/ })).toBeTruthy();
    expect(screen.queryByText('Няма чакащи покани')).toBeNull();
    // The list was read again by the key of the generated client, once.
    expect(asked.filter((a) => a === 'invitations').length).toBe(before + 1);
    expect(sent).toEqual([{ path: `/api/v1/workspaces/${WORKSPACE_ID}/invitations`, key: expect.stringMatching(/\S+/), body: { email: KOLEGA } }]);
  });

  test('К7: a finding marked „Наред е“ with a reason is gone from the card right after the answer', async () => {
    await open(`/c/${COMPANY_ID}`);
    await waitFor(() => screen.getByText(FINDING.message), WAIT);

    fireEvent.click(screen.getByRole('button', { name: 'Наред е' }));
    const dialog = await waitFor(() => screen.getByRole('dialog'), WAIT);
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Причина' }), { target: { value: 'Фирмата няма офис' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Наред е' }));

    // К7: "тя изчезва от списъка веднага след отговора"
    await waitFor(() => expect(screen.queryByText(FINDING.message)).toBeNull(), AT_ONCE);
    expect(sent).toEqual([
      {
        path: `/api/v1/companies/${COMPANY_ID}/findings/${FINDING.id}/dismiss`,
        key: expect.stringMatching(/\S+/),
        body: { reason: 'Фирмата няма офис', version: 1 },
      },
    ]);
  });
});
