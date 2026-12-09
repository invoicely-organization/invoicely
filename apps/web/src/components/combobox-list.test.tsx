// @vitest-environment jsdom
// INV-227 "Нова фактура: контрагент и продукт от списък при клик": Combobox with the list at a click and the add row
// first (opt-in, for „Контрагент“ and „Продукт или услуга“; „Държава“ keeps the list of INV-111). К1, К2, К4, К6, К8,
// К9 and К11 for the shared part; the pickers are tested in their own files and in the scenario.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Combobox, type ComboboxAddRow, type ComboboxOption } from './combobox';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// The counterparties of the scenarios of M2.
const IVAN: ComboboxOption = { value: '0193a2c4-7d1e-7a10-9b2f-3c4d5e6f7a91', label: 'Иван Тестов', description: 'физическо лице' };
const KLIENT_DVE: ComboboxOption = { value: '0193a2c4-7d1e-7a10-9b2f-3c4d5e6f7a92', label: 'Клиент Две ЕООД', description: '999000120' };
const KLIENT_EDNO: ComboboxOption = { value: '0193a2c4-7d1e-7a10-9b2f-3c4d5e6f7a93', label: 'Клиент Едно ООД', description: 'BG999000113' };
const ALL = [IVAN, KLIENT_DVE, KLIENT_EDNO];

type Search = (query: string, signal?: AbortSignal) => Promise<readonly ComboboxOption[]>;

const searchOf = (options: readonly ComboboxOption[]) =>
  vi.fn<Search>(async (query) => options.filter((o) => o.label.toLocaleLowerCase('bg').includes(query.toLocaleLowerCase('bg'))));

function Picker(props: { readonly search: Search; readonly onAdd?: (query: string) => void; readonly emptyLabel?: string }) {
  const [value, setValue] = useState<ComboboxOption | null>(null);
  const addRow: ComboboxAddRow = { label: () => 'Добави нов контрагент', onSelect: props.onAdd ?? (() => undefined) };
  return (
    <Combobox
      value={value}
      onChange={setValue}
      search={props.search}
      listOnClick
      addRow={addRow}
      emptyLabel={props.emptyLabel}
      noResultsLabel={(query) => `Няма контрагент „${query}“`}
      placeholder="Търси по име или ЕИК"
    />
  );
}

function LinePicker(props: { readonly search: Search }) {
  const [text, setText] = useState('');
  const addRow: ComboboxAddRow = {
    label: (query) => (query === '' ? 'Нов продукт или услуга' : `Нов: „${query}“`),
    note: () => 'влиза в „Продукти и услуги“ при издаване',
    onSelect: () => undefined,
  };
  return <Combobox value={null} onChange={() => undefined} text={text} onTextChange={setText} search={props.search} listOnClick addRow={addRow} />;
}

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function click(element: HTMLElement) {
  await act(async () => {
    fireEvent.click(element);
  });
  await settle();
}

async function type(input: HTMLElement, text: string) {
  await act(async () => {
    fireEvent.change(input, { target: { value: text } });
  });
  await settle(300);
}

async function key(input: HTMLElement, name: string) {
  await act(async () => {
    fireEvent.keyDown(input, { key: name });
  });
  await settle();
}

const rows = () => screen.getAllByRole('option').map((o) => o.getAttribute('aria-label') ?? o.textContent);

describe('INV-227: the list at a click and the add row', () => {
  test('К1: a click in the empty field shows „Добави нов контрагент“ first and the saved ones under it, without typing', async () => {
    const search = searchOf(ALL);
    render(<Picker search={search} />);
    const field = screen.getByRole('combobox');
    expect(field.getAttribute('placeholder')).toBe('Търси по име или ЕИК');
    await click(field);
    expect(search).toHaveBeenCalledWith('', expect.anything()); // К1: „веднага, без да пиша“
    expect(rows()).toEqual(['Добави нов контрагент', 'Иван Тестов · физическо лице', 'Клиент Две ЕООД · 999000120', 'Клиент Едно ООД · BG999000113']);
  });

  test('К2: what is typed filters the list and the add row stays first; with none, „Няма контрагент „…““ under it', async () => {
    render(<Picker search={searchOf(ALL)} />);
    const field = screen.getByRole('combobox');
    await click(field);
    await type(field, 'едно');
    expect(rows()).toEqual(['Добави нов контрагент', 'Клиент Едно ООД · BG999000113']);
    await type(field, 'zzz');
    expect(rows()).toEqual(['Добави нов контрагент']);
    expect(screen.getByText('Няма контрагент „zzz“')).toBeTruthy();
  });

  test('К1: the add row is there at the click, before the saved ones come, and after a failed search, which a click asks again', async () => {
    let answer: (options: readonly ComboboxOption[]) => void = () => undefined;
    const slow = vi.fn<Search>(() => new Promise((resolve) => (answer = resolve)));
    const { unmount } = render(<Picker search={slow} />);
    await click(screen.getByRole('combobox'));
    expect(rows()).toEqual(['Добави нов контрагент']);
    await act(async () => answer(ALL));
    expect(rows()).toHaveLength(4);
    unmount();

    const failing = vi.fn<Search>().mockRejectedValueOnce(new Error('503')).mockResolvedValue(ALL);
    render(<Picker search={failing} />);
    const field = screen.getByRole('combobox');
    await click(field);
    expect(rows()).toEqual(['Добави нов контрагент']);
    expect(screen.getByText('Търсенето не успя. Опитай пак.')).toBeTruthy();
    await click(field);
    expect(failing).toHaveBeenCalledTimes(2);
    expect(rows()).toHaveLength(4);
  });

  test('К4: with nothing saved the list at a click is the add row and „Още няма записани контрагенти“', async () => {
    render(<Picker search={searchOf([])} emptyLabel="Още няма записани контрагенти" />);
    await click(screen.getByRole('combobox'));
    expect(rows()).toEqual(['Добави нов контрагент']);
    expect(screen.getByText('Още няма записани контрагенти')).toBeTruthy();
  });

  test('К6: after a choice, a click in the field again shows the add row and all the saved ones', async () => {
    const search = searchOf(ALL);
    render(<Picker search={search} />);
    const field = screen.getByRole('combobox');
    await click(field);
    await click(screen.getByRole('option', { name: /Клиент Едно ООД/ }));
    expect((field as HTMLInputElement).value).toBe('Клиент Едно ООД');
    expect(screen.queryByRole('listbox')).toBeNull();
    await click(field);
    expect(search).toHaveBeenLastCalledWith('', expect.anything()); // К6: „всички записани“, not the chosen name
    expect(rows()).toHaveLength(4);
    expect(rows()[0]).toBe('Добави нов контрагент');
  });

  test('К11: the arrows open the list and go through the add row, Enter chooses it with the text typed, Esc closes', async () => {
    const onAdd = vi.fn<(query: string) => void>();
    render(<Picker search={searchOf(ALL)} onAdd={onAdd} />);
    const field = screen.getByRole('combobox');
    field.focus();
    await key(field, 'ArrowDown');
    expect(screen.getByRole('listbox')).toBeTruthy(); // the arrows open it from the keyboard
    await key(field, 'ArrowDown');
    expect(screen.getByRole('option', { name: 'Добави нов контрагент' }).getAttribute('aria-selected')).toBe('true');
    await key(field, 'ArrowDown');
    expect(screen.getByRole('option', { name: /Иван Тестов/ }).getAttribute('aria-selected')).toBe('true');
    await key(field, 'ArrowUp');
    await key(field, 'Enter');
    expect(onAdd).toHaveBeenCalledWith('');
    expect(screen.queryByRole('listbox')).toBeNull();
    await type(field, 'Нова фирма');
    await key(field, 'ArrowDown');
    await key(field, 'Enter');
    expect(onAdd).toHaveBeenLastCalledWith('Нова фирма'); // „написаното влиза ... в името“ (К5) is the form's
    await click(field);
    await key(field, 'Escape');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  test('К5: the add row takes the text typed at once, with Enter or a click before its search has run', async () => {
    const onAdd = vi.fn<(query: string) => void>();
    render(<Picker search={searchOf(ALL)} onAdd={onAdd} />);
    const field = screen.getByRole('combobox');
    field.focus();
    await click(field);
    await key(field, 'ArrowDown');
    expect(screen.getByRole('option', { name: 'Добави нов контрагент' }).getAttribute('aria-selected')).toBe('true');
    await act(async () => {
      fireEvent.change(field, { target: { value: '999000113' } });
    });
    await key(field, 'Enter'); // under 300 ms after the last letter: no search for it yet
    expect(onAdd).toHaveBeenLastCalledWith('999000113'); // К5: „написаното в полето влиза в ЕИК“
    await click(field);
    await act(async () => {
      fireEvent.change(field, { target: { value: '999000145' } });
    });
    await click(screen.getByRole('option', { name: 'Добави нов контрагент' }));
    expect(onAdd).toHaveBeenLastCalledWith('999000145');
  });

  test('К8: in a line the add row is „Нов продукт или услуга“, then „Нов: „…““ with what is typed, and its note', async () => {
    const products: readonly ComboboxOption[] = [
      { value: '0193a2c4-7d1e-7a10-9b2f-3c4d5e6f7aa1', label: 'Консултантски услуги', description: 'час · 100,00 €' },
      { value: '0193a2c4-7d1e-7a10-9b2f-3c4d5e6f7aa3', label: 'Обучение', description: 'час · 60,00 €' },
    ];
    render(<LinePicker search={searchOf(products)} />);
    const field = screen.getByRole('combobox');
    await click(field);
    expect(rows()).toEqual([
      'Нов продукт или услуга · влиза в „Продукти и услуги“ при издаване',
      'Консултантски услуги · час · 100,00 €',
      'Обучение · час · 60,00 €',
    ]);
    await type(field, 'Обучение по AI');
    expect(rows()).toEqual(['Нов: „Обучение по AI“ · влиза в „Продукти и услуги“ при издаване']);
    await type(field, 'Обуч');
    expect(rows()).toEqual(['Нов: „Обуч“ · влиза в „Продукти и услуги“ при издаване', 'Обучение · час · 60,00 €']);
  });

  test('К9: in a line with no products saved the list at a click is the add row and the empty line', async () => {
    function EmptyLine() {
      const [text, setText] = useState('');
      return (
        <Combobox
          value={null}
          onChange={() => undefined}
          text={text}
          onTextChange={setText}
          search={async () => []}
          listOnClick
          addRow={{ label: () => 'Нов продукт или услуга', onSelect: () => undefined }}
          emptyLabel="Още няма записани продукти и услуги"
        />
      );
    }
    render(<EmptyLine />);
    await click(screen.getByRole('combobox'));
    expect(rows()).toEqual(['Нов продукт или услуга']);
    expect(screen.getByText('Още няма записани продукти и услуги')).toBeTruthy();
  });
});
