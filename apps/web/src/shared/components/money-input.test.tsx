// @vitest-environment jsdom
// INV-111 К1, К2, К3: MoneyInput turns the text into integer euro cents with operations on the text (ADR-001 §5).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/shared/components/index.ts exports `MoneyInput`.
// - MoneyInput is a controlled field that takes the spread `field` of react-hook-form's <Controller> (Agent notes: "работят
//   и като контролирани полета в react-hook-form"): `value: number | null` (integer euro cents), `onChange(cents: number
//   | null)`, `onBlur()`, `name`, `ref` (to the input element), `disabled`; and `allowNegative?: boolean`, false by default.
// - It renders one text field (role "textbox"). When the text is not a valid amount it shows its own message under the
//   field and does not pass a number on to the form ("стойността не се подава": no number reaches onSubmit).
// - The tests type into the field, leave it (blur) and submit the form; the value is read from what the form submits.
import { cleanup, fireEvent, render, screen, act } from '@testing-library/react';
import { Controller, useForm } from 'react-hook-form';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Button } from '../ui/button';
import { MoneyInput } from './index';

afterEach(cleanup);

interface AmountForm {
  amount: number | null;
}

function AmountHarness(props: { readonly onValid: (values: AmountForm) => void; readonly allowNegative?: boolean }) {
  const form = useForm<AmountForm>({ defaultValues: { amount: null } });
  return (
    <form noValidate onSubmit={form.handleSubmit(props.onValid)}>
      <Controller
        control={form.control}
        name="amount"
        render={({ field }) =>
          props.allowNegative === undefined ? (
            <MoneyInput {...field} />
          ) : (
            <MoneyInput {...field} allowNegative={props.allowNegative} />
          )
        }
      />
      <Button type="submit">Запиши</Button>
    </form>
  );
}

// ADR-001 §7: the thousands are split by a no-break space; the criterion writes a plain one. Both count as the space.
const NO_BREAK_SPACES = new RegExp('[\\u00a0\\u202f]', 'g');
const plain = (text: string): string => text.replace(NO_BREAK_SPACES, ' ');

async function typeAndSubmit(text: string, allowNegative?: boolean) {
  const onValid = vi.fn<(values: AmountForm) => void>();
  render(allowNegative === undefined ? <AmountHarness onValid={onValid} /> : <AmountHarness onValid={onValid} allowNegative={allowNegative} />);
  const input = screen.getByRole('textbox');
  if (!(input instanceof HTMLInputElement)) throw new Error('MoneyInput renders no input element');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.blur(input);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Запиши' }));
  });
  const submitted = onValid.mock.calls.at(-1)?.[0];
  return { input, submitted };
}

// The text under the field: it is in the page and comes after the field.
function expectMessageUnder(input: HTMLElement, message: string) {
  const el = screen.getByText(message);
  expect(input.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // "под полето"
}

describe('К1: MoneyInput gives integer cents and shows the amount formatted', () => {
  test('К1: "1 160,5" gives 116050 and shows "1 160,50" after leaving the field', async () => {
    const { input, submitted } = await typeAndSubmit('1 160,5');
    expect(submitted?.amount).toBe(116050); // К1: „1 160,5“ ... стойността е 116050
    expect(plain(input.value)).toBe('1 160,50'); // К1: след излизане от полето пише „1 160,50“
  });

  test('К1: "1160.50" gives 116050 and shows "1 160,50" after leaving the field', async () => {
    const { input, submitted } = await typeAndSubmit('1160.50');
    expect(submitted?.amount).toBe(116050); // К1: „1160.50“ ... стойността е 116050
    expect(plain(input.value)).toBe('1 160,50'); // К1
  });

  test('К1: "0,5" gives 50', async () => {
    const { submitted } = await typeAndSubmit('0,5');
    expect(submitted?.amount).toBe(50); // К1: „0,5“ дава 50
  });

  test('К1: an empty field gives null', async () => {
    const onValid = vi.fn<(values: AmountForm) => void>();
    render(<AmountHarness onValid={onValid} />);
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Запиши' }));
    });
    expect(onValid).toHaveBeenCalledTimes(1);
    expect(onValid.mock.calls[0]?.[0].amount).toBeNull(); // К1: празно дава null
  });
});

describe('К2: MoneyInput refuses more than 2 decimals and text that is not an amount', () => {
  test.each(['12,345', '12,3,4', 'abc'])('К2: "%s" shows "Въведи сума с до 2 знака след запетаята" and passes no value', async (text) => {
    const { input, submitted } = await typeAndSubmit(text);
    expectMessageUnder(input, 'Въведи сума с до 2 знака след запетаята'); // К2
    expect(typeof submitted?.amount).not.toBe('number'); // К2: стойността не се подава
  });
});

describe('К3: MoneyInput refuses a negative amount by default', () => {
  test('К3: with allowNegative={false}, "-5" shows "Сумата не може да е отрицателна"', async () => {
    const { input } = await typeAndSubmit('-5', false);
    expectMessageUnder(input, 'Сумата не може да е отрицателна'); // К3
  });

  test('К3: without allowNegative (false by default), "-5" shows "Сумата не може да е отрицателна"', async () => {
    const { input } = await typeAndSubmit('-5');
    expectMessageUnder(input, 'Сумата не може да е отрицателна'); // К3: allowNegative={false} (по подразбиране)
  });
});
