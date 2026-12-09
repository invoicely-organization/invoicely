// @vitest-environment jsdom
// INV-224 К10: the choice of a product, the part the lines of „Нова фактура“ (INV-219) will use: I type, I see the code,
// the name and the unit, I choose with Enter; a stopped product is not offered; with no results „Добави нов“ opens the
// same dialog „Нов продукт или услуга“. The api is answered by the MSW mocks of the contract of INV-150: „1 ·
// Консултантски услуги“ (час), „2 · Лаптоп“ (бр.) and the stopped „АРХ-01 · Абонамент за поддръжка на принтер“.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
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

const picked: (Product | null)[] = [];

function Harness() {
  const [value, setValue] = useState<Product | null>(null);
  return (
    <ProductPicker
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

function renderPicker(): void {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Harness />
    </QueryClientProvider>,
  );
}

async function typeInto(text: string): Promise<HTMLElement> {
  const input = await waitFor(() => screen.getByRole('combobox', { name: LABEL }), WAIT);
  fireEvent.change(input, { target: { value: text } });
  return input;
}

test('К10: „кон“ shows „1 · Консултантски услуги · час“, and Enter chooses it', async () => {
  renderPicker();
  const input = await typeInto('кон');
  await waitFor(() => expect(screen.getByRole('option', { name: '1 · Консултантски услуги · час' })).toBeTruthy(), WAIT);
  expect(screen.getAllByRole('option')).toHaveLength(1);
  await act(async () => {
    fireEvent.keyDown(input, { key: 'ArrowDown' });
  });
  await act(async () => {
    fireEvent.keyDown(input, { key: 'Enter' });
  });
  expect(picked.at(-1)).toMatchObject({ id: USLUGI_ID, code: '1', name: 'Консултантски услуги', unitCode: 'HUR', defaultUnitPrice: '100' });
  expect(screen.queryByRole('option')).toBeNull();
  expect((input as HTMLInputElement).value).toBe('1 · Консултантски услуги · час');
});

test('К10: a stopped product is not offered: the picker asks only for the active ones, and „принтер“ finds nothing', async () => {
  renderPicker();
  await typeInto('принтер'); // „Абонамент за поддръжка на принтер“ is stopped
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Няма резултати'), WAIT);
  expect(screen.queryByRole('option')).toBeNull();
  expect(searches.map((s) => s.get('active'))).toEqual(['true']);
});

test('К10: with no results „Добави нов“ opens the same dialog „Нов продукт или услуга“, and the product saved there is the chosen one', async () => {
  renderPicker();
  await typeInto('Обучение');
  const add = await waitFor(() => screen.getByRole('button', { name: 'Добави нов' }), WAIT);
  await act(async () => {
    fireEvent.click(add);
  });
  const dialog = await waitFor(() => screen.getByRole('dialog', { name: 'Нов продукт или услуга' }), WAIT);
  const name = await waitFor(() => within(dialog).getByRole('textbox', { name: 'Име' }), WAIT);
  expect((name as HTMLInputElement).value).toBe('Обучение'); // what was typed in the search is the name
  expect(within(dialog).getByRole('textbox', { name: 'Цена без ДДС' })).toBeTruthy();
  expect(within(dialog).getByRole('button', { name: 'Промени вид, код, мярка' })).toBeTruthy();
  // „Запиши“ waits for the code the api proposes.
  await waitFor(() => expect((within(dialog).getByRole('button', { name: 'Запиши' }) as HTMLButtonElement).disabled).toBe(false), WAIT);
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Запиши' }));
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
  expect(picked.at(-1)).toMatchObject({ name: 'Обучение', kind: 'service', unitCode: 'HUR', isActive: true });
});
