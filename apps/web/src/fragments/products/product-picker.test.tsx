// @vitest-environment jsdom
// What a line of „Нова фактура“ sells (INV-226 К9–К11, in place of the choice of INV-224 К10): free text; the active
// products that match are offered as „name · unit · price“, with no code, and under them what becomes of the text; a
// stopped product is not offered; nothing found opens nothing. The api is answered by the MSW mocks of the contract of
// INV-150: „Консултантски услуги“ (час, 100), „Лаптоп“ (бр.) and the stopped „Абонамент за поддръжка на принтер“.
// INV-227 К8: the first row of the list is „+ Нов: „…““ with what becomes of the text, in place of the line under the
// suggestions, and it stays when nothing matches.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setupServer } from 'msw/node';
import { useState } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '../../services/query-client';
import { productsHandlers } from '../../services/mocks/products';
import type { Product } from '../../services/products';
import { ProductPicker } from './product-picker';

vi.mock('../../helpers/auth/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../helpers/auth/auth')>();
  return { ...actual, hasSession: async () => true, accessToken: async () => null };
});

const API_URL = 'https://api-probe224p.invoicely-test.example.bg';
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e24';
const USLUGI_ID = '0193d150-0001-7a00-8000-000000000001';
const WAIT = { timeout: 5_000 };
const LABEL = 'Продукт или услуга';

const server = setupServer(...productsHandlers);

// What the picker asked the list for.
const searches: URLSearchParams[] = [];
server.events.on('request:start', ({ request }) => {
  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname.endsWith('/products')) searches.push(url.searchParams);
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
  searches.length = 0;
  picked.length = 0;
});
afterEach(() => {
  server.resetHandlers();
  cleanup();
});

const picked: Product[] = [];

function Harness() {
  const [text, setText] = useState('');
  return (
    <ProductPicker
      companyId={COMPANY_ID}
      label={LABEL}
      text={text}
      onTextChange={setText}
      onPick={(product) => {
        picked.push(product);
        setText(product.name);
      }}
    />
  );
}

function renderPicker(): QueryClient {
  const client = createQueryClient();
  render(
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>,
  );
  return client;
}

async function typeInto(text: string): Promise<HTMLElement> {
  const input = await waitFor(() => screen.getByRole('combobox', { name: LABEL }), WAIT);
  fireEvent.change(input, { target: { value: text } });
  return input;
}

const NEW_ROW = (typed: string) => `Нов: „${typed}“ · влиза в „Продукти и услуги“ при издаване`; // INV-227 К8

test('К11, INV-227 К8: „кон“ offers „Консултантски услуги · час · 100,00 €“ under „Нов: „кон““, and Enter fills the line', async () => {
  renderPicker();
  const input = await typeInto('кон');
  // The sum and the euro sign are held together by a no-break space, as every sum is shown (helpers/money).
  await waitFor(() => expect(screen.getByRole('option', { name: 'Консултантски услуги · час · 100,00\u00a0€' })).toBeTruthy(), WAIT);
  expect(screen.getAllByRole('option').map((o) => o.getAttribute('aria-label') ?? o.textContent)).toEqual([NEW_ROW('кон'), 'Консултантски услуги · час · 100,00\u00a0€']);
  for (const key of ['ArrowDown', 'ArrowDown', 'Enter']) {
    await act(async () => {
      fireEvent.keyDown(input, { key });
    });
  }
  expect(picked.at(-1)).toMatchObject({ id: USLUGI_ID, name: 'Консултантски услуги', unitCode: 'HUR', defaultUnitPrice: '100' });
  expect(screen.queryByRole('option')).toBeNull();
  expect(screen.getByDisplayValue('Консултантски услуги')).toBe(input);
});

test('К10, INV-227 К8: „Разработка на софтуер“ matches nothing: the field keeps the text, the list is only „Нов: „…““, no button or window opens', async () => {
  const client = renderPicker();
  const input = await typeInto('Разработка на софтуер');
  await waitFor(() => expect(searches.map((s) => s.get('q'))).toEqual(['Разработка на софтуер']), WAIT);
  // The answer of the search is in: what the field shows now is what it shows after it.
  await waitFor(() => expect(client.isFetching()).toBe(0), WAIT);
  expect(screen.getByDisplayValue('Разработка на софтуер')).toBe(input);
  expect(screen.getAllByRole('option').map((o) => o.getAttribute('aria-label') ?? o.textContent)).toEqual([NEW_ROW('Разработка на софтуер')]);
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(picked).toEqual([]);
});

test('К11: a stopped product is not offered: the field asks only for the active ones, and „принтер“ offers nothing', async () => {
  const client = renderPicker();
  await typeInto('принтер'); // „Абонамент за поддръжка на принтер“ is stopped
  await waitFor(() => expect(searches.map((s) => s.get('active'))).toEqual(['true']), WAIT);
  await waitFor(() => expect(client.isFetching()).toBe(0), WAIT);
  expect(screen.getAllByRole('option').map((o) => o.getAttribute('aria-label') ?? o.textContent)).toEqual([NEW_ROW('принтер')]);
});
