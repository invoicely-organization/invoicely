// @vitest-environment jsdom
// INV-111 К11: Combobox, a field for a choice with search: I type, I see up to 20 suggestions from the given function,
// I choose with the arrows and Enter; it has "Няма резултати" and an optional action "Добави нов" (since INV-227 the
// first row of the list, `addRow`).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/components/index.ts exports `Combobox` and the type `ComboboxOption` ({ value: string; label:
//   string; description?: string }).
// - Props: `value: ComboboxOption | null`, `onChange(option: ComboboxOption | null)`, `search(query: string, signal?:
//   AbortSignal): Promise<readonly ComboboxOption[]>`, optional `addRow` ({ label(query), onSelect(query) }).
// - The text field has role "combobox"; the suggestions have role "option" (WAI-ARIA combobox with a listbox).
// - The search is called 300 ms after the last letter (as the preview in ADR-001 §5), not when the field gets focus.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef, useEffect, useState } from 'react';
import { Controller, useForm, type UseFormReturn } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Input } from './input';
import { applyApiErrors } from './apply-api-errors';
import { Combobox } from './combobox';
import type { ComboboxAddRow, ComboboxOption } from './combobox';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// Made-up counterparties: Bulgarian names, 9-digit EIK.
const KLIMATEH: ComboboxOption = { value: '0193a2c4-7d1e-7a10-9b2f-3c4d5e6f7a81', label: 'Климатех ООД', description: 'ЕИК 204567893' };
const KLINIKA: ComboboxOption = { value: '0193a2c4-7d1e-7a10-9b2f-3c4d5e6f7a82', label: 'Клиника Света Анна АД', description: 'ЕИК 131234568' };
const KLIVIA: ComboboxOption = { value: '0193a2c4-7d1e-7a10-9b2f-3c4d5e6f7a83', label: 'Кливия Трейд ЕООД', description: 'ЕИК 206789012' };

type Search = (query: string, signal?: AbortSignal) => Promise<readonly ComboboxOption[]>;

function CounterpartyHarness(props: {
  readonly search: Search;
  readonly onChange: (option: ComboboxOption | null) => void;
  readonly addRow?: ComboboxAddRow;
}) {
  const [value, setValue] = useState<ComboboxOption | null>(null);
  const onChange = (option: ComboboxOption | null) => {
    props.onChange(option);
    setValue(option);
  };
  return props.addRow === undefined ? (
    <Combobox value={value} onChange={onChange} search={props.search} />
  ) : (
    <Combobox value={value} onChange={onChange} search={props.search} addRow={props.addRow} />
  );
}

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function type(input: HTMLElement, text: string) {
  await act(async () => {
    fireEvent.change(input, { target: { value: text } });
  });
}

// Types "кли" letter by letter, 100 ms apart, and waits 300 ms after the last letter.
async function typeKli(input: HTMLElement) {
  input.focus();
  await type(input, 'к');
  await wait(100);
  await type(input, 'кл');
  await wait(100);
  await type(input, 'кли');
}

describe('К11: Combobox', () => {
  test('К11: typing "кли" calls the search once, 300 ms after the last letter, and shows the suggestions', async () => {
    const search = vi.fn<Search>(async () => [KLIMATEH, KLINIKA, KLIVIA]);
    render(<CounterpartyHarness search={search} onChange={vi.fn()} />);
    const input = screen.getByRole('combobox');

    await typeKli(input);
    await wait(299);
    expect(search).not.toHaveBeenCalled(); // К11: 300 ms след последната буква
    await wait(1);
    expect(search).toHaveBeenCalledTimes(1); // К11: функцията за търсене се вика веднъж
    expect(search.mock.calls[0]?.[0]).toBe('кли'); // К11
    await wait(0);

    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining('Климатех ООД'),
      expect.stringContaining('Клиника Света Анна АД'),
      expect.stringContaining('Кливия Трейд ЕООД'),
    ]); // К11: виждам предложенията

    await wait(1000);
    expect(search).toHaveBeenCalledTimes(1); // К11: веднъж
  });

  test('К11: arrow down and Enter choose the first suggestion', async () => {
    const search = vi.fn<Search>(async () => [KLIMATEH, KLINIKA, KLIVIA]);
    const onChange = vi.fn<(option: ComboboxOption | null) => void>();
    render(<CounterpartyHarness search={search} onChange={onChange} />);
    const input = screen.getByRole('combobox');

    await typeKli(input);
    await wait(300);
    expect(screen.getAllByRole('option')).toHaveLength(3);
    await act(async () => {
      fireEvent.keyDown(input, { key: 'ArrowDown', code: 'ArrowDown' });
    });
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0]).toMatchObject({ value: KLIMATEH.value }); // К11: стрелка надолу и Enter избират първото
  });

  test('К11: at most 20 suggestions are shown', async () => {
    const many: ComboboxOption[] = Array.from({ length: 25 }, (_, i) => ({
      value: `0193a2c4-7d1e-7a10-9b2f-3c4d5e6f${String(7100 + i)}`,
      label: `Климатех ${i + 1} ООД`,
      description: `ЕИК ${String(204567000 + i)}`,
    }));
    const search = vi.fn<Search>(async () => many);
    render(<CounterpartyHarness search={search} onChange={vi.fn()} />);
    await typeKli(screen.getByRole('combobox'));
    await wait(300);
    expect(screen.getAllByRole('option')).toHaveLength(20); // "Какво правим", Combobox: до 20 предложения
  });

  test('К11: with no results it shows "Няма резултати" and no "Добави нов" when no action is given', async () => {
    const search = vi.fn<Search>(async () => []);
    render(<CounterpartyHarness search={search} onChange={vi.fn()} />);
    await typeKli(screen.getByRole('combobox'));
    await wait(300);
    expect(screen.getByText('Няма резултати')).toBeTruthy(); // К11: без резултати пише „Няма резултати“
    expect(screen.queryByText(/Добави нов/)).toBeNull(); // К11: „Добави нов“ е само ако е подадено действие
  });

  test('К11: with no results and an action given, "Добави нов" is the first row and runs the action with the text typed', async () => {
    const search = vi.fn<Search>(async () => []);
    const onSelect = vi.fn<(query: string) => void>();
    render(<CounterpartyHarness search={search} onChange={vi.fn()} addRow={{ label: () => 'Добави нов', onSelect }} />);
    await typeKli(screen.getByRole('combobox'));
    await wait(300);
    const addNew = screen.getByRole('option', { name: 'Добави нов' }); // К11: действие „Добави нов“
    expect(screen.getAllByRole('option')[0]).toBe(addNew); // INV-227 К1: най-отгоре в списъка
    await act(async () => {
      fireEvent.click(addNew);
    });
    expect(onSelect).toHaveBeenCalledWith('кли'); // "Какво правим": действие „Добави нов“ с написаното
  });
});

// INV-192 К2 (review warning on INV-111, combobox.tsx:14): Combobox takes `ref?: Ref<HTMLInputElement>` and passes it to
// its text field, as MoneyInput and DateInput do, so that it works as a controlled field of react-hook-form (INV-111
// Agent notes) and applyApiErrors can focus it when the API returns an error for `counterpartyId` (INV-111 К9).
interface CounterpartyForm {
  counterpartyId: string | null;
}

const COUNTERPARTIES: readonly ComboboxOption[] = [KLIMATEH, KLINIKA, KLIVIA];

function CounterpartyFormHarness(props: { readonly onForm: (form: UseFormReturn<CounterpartyForm>) => void }) {
  const form = useForm<CounterpartyForm>({ defaultValues: { counterpartyId: KLIMATEH.value } });
  const { onForm } = props;
  useEffect(() => {
    onForm(form);
  }, [form, onForm]);
  return (
    <form noValidate>
      <Input aria-label="Номер на фактурата" defaultValue="0000000419" />
      <Controller
        control={form.control}
        name="counterpartyId"
        render={({ field }) => (
          <Combobox
            ref={field.ref}
            value={COUNTERPARTIES.find((c) => c.value === field.value) ?? null}
            onChange={(option) => field.onChange(option?.value ?? null)}
            search={async () => COUNTERPARTIES}
          />
        )}
      />
    </form>
  );
}

describe('К2 (INV-192): Combobox passes its ref to the text field', () => {
  test('К2: a ref given to Combobox points to its text field (role "combobox")', () => {
    const ref = createRef<HTMLInputElement>();
    render(<Combobox ref={ref} value={null} onChange={vi.fn()} search={async () => []} />);
    expect(ref.current).not.toBeNull(); // К2: ref се подава на Input
    expect(ref.current).toBe(screen.getByRole('combobox')); // К2: ref е текстовото поле
  });

  test('К2: applyApiErrors with an error for "counterpartyId" focuses the Combobox in react-hook-form', async () => {
    let current: UseFormReturn<CounterpartyForm> | undefined;
    render(<CounterpartyFormHarness onForm={(f) => (current = f)} />);
    if (current === undefined) throw new Error('the harness gave no form');
    const form = current;
    screen.getByLabelText('Номер на фактурата').focus();
    await act(async () => {
      applyApiErrors(form, [{ path: 'counterpartyId', message: 'Контрагентът не е намерен' }]);
    });
    await wait(0);
    expect(form.getFieldState('counterpartyId').error?.message).toBe('Контрагентът не е намерен'); // К2
    expect(document.activeElement).toBe(screen.getByRole('combobox')); // К2 (INV-111 К9): фокусът е там
  });
});
