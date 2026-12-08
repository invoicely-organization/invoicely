// @vitest-environment jsdom
// INV-223 К14: the choice of a counterparty, the part „Нова фактура“ (INV-219) will use: I type, I see the name with the
// ЕИК or the VAT number, I choose with Enter; with no results „Добави нов контрагент“ leads to „Нов контрагент“. The api
// is answered by the MSW mocks of the contract of INV-132, whose search knows the transliteration („кун“ finds Kunde).
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { setupServer } from 'msw/node';
import { useState } from 'react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createQueryClient } from '../../services/query-client';
import { counterpartiesHandlers } from '../../services/mocks/counterparties';
import { CounterpartyPicker, type PickedCounterparty } from './counterparty-picker';

vi.mock('../../helpers/auth/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../helpers/auth/auth')>();
  return { ...actual, hasSession: async () => true, accessToken: async () => null };
});

const API_URL = 'https://api-probe223p.invoicely-test.example.bg';
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e23';
const KUNDE_ID = '0193d132-0003-7a00-8000-000000000003';
const WAIT = { timeout: 5_000 };
const LABEL = 'Получател';

const server = setupServer(...counterpartiesHandlers);

beforeAll(() => {
  vi.stubEnv('VITE_API_URL', API_URL);
  server.listen();
});
afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
});
afterEach(() => {
  server.resetHandlers();
  cleanup();
});

const picked: (PickedCounterparty | null)[] = [];

function Harness() {
  const [value, setValue] = useState<PickedCounterparty | null>(null);
  return (
    <CounterpartyPicker
      companyId={COMPANY_ID}
      label={LABEL}
      value={value}
      onChange={(next) => {
        picked.push(next);
        setValue(next);
      }}
    />
  );
}

// The picker on a page of a small router, so „Добави нов контрагент“ has where to lead.
function renderPicker() {
  const rootRoute = createRootRoute();
  const start = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Harness });
  const added = createRoute({ getParentRoute: () => rootRoute, path: 'c/$companyId/counterparties/new', component: () => null });
  const router = createRouter({ routeTree: rootRoute.addChildren([start, added]), history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

async function typeInto(text: string): Promise<HTMLElement> {
  const input = await waitFor(() => screen.getByRole('combobox', { name: LABEL }), WAIT);
  fireEvent.change(input, { target: { value: text } });
  return input;
}

test('К14: „кун“ shows „Kunde GmbH · DE999000138“, and Enter chooses it', async () => {
  picked.length = 0;
  renderPicker();
  const input = await typeInto('кун');
  const option = await waitFor(() => screen.getByRole('option', { name: 'Kunde GmbH · DE999000138' }), WAIT);
  expect(screen.getAllByRole('option')).toHaveLength(1);
  expect(option).toBeTruthy();
  await act(async () => {
    fireEvent.keyDown(input, { key: 'ArrowDown' });
  });
  await act(async () => {
    fireEvent.keyDown(input, { key: 'Enter' });
  });
  expect(picked.at(-1)).toEqual({ id: KUNDE_ID, name: 'Kunde GmbH', identifier: 'DE999000138' });
  expect(screen.queryByRole('option')).toBeNull();
});

test('К14: with no results „Добави нов контрагент“ leads to „Нов контрагент“', async () => {
  const router = renderPicker();
  await typeInto('няма такъв');
  const add = await waitFor(() => screen.getByRole('button', { name: 'Добави нов контрагент' }), WAIT);
  await act(async () => {
    fireEvent.click(add);
  });
  await waitFor(() => expect(router.state.location.pathname).toBe(`/c/${COMPANY_ID}/counterparties/new`), WAIT);
});
