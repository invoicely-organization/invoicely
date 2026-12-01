// @vitest-environment jsdom
// INV-111 К4: DecimalInput for a quantity and a unit price: up to 4 decimals, the value is text with a decimal point
// (ADR-003 §1: numeric(18,4)).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/shared/components/index.ts exports `DecimalInput`.
// - DecimalInput is a controlled field that takes the spread `field` of react-hook-form's <Controller>: `value: string |
//   null`, `onChange(value: string | null)`, `onBlur()`, `name`, `ref` (to the input element), `disabled`.
// - It renders one text field (role "textbox") and shows its own message under the field when the text is not valid.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Controller, useForm } from 'react-hook-form';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Button } from '../ui/button';
import { DecimalInput } from './index';

afterEach(cleanup);

interface QuantityForm {
  quantity: string | null;
}

function QuantityHarness(props: { readonly onValid: (values: QuantityForm) => void }) {
  const form = useForm<QuantityForm>({ defaultValues: { quantity: null } });
  return (
    <form noValidate onSubmit={form.handleSubmit(props.onValid)}>
      <Controller control={form.control} name="quantity" render={({ field }) => <DecimalInput {...field} />} />
      <Button type="submit">Запиши</Button>
    </form>
  );
}

async function typeAndSubmit(text: string) {
  const onValid = vi.fn<(values: QuantityForm) => void>();
  render(<QuantityHarness onValid={onValid} />);
  const input = screen.getByRole('textbox');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.blur(input);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Запиши' }));
  });
  return { input, submitted: onValid.mock.calls.at(-1)?.[0] };
}

describe('К4: DecimalInput gives text with a decimal point and up to 4 decimals', () => {
  test('К4: "2,5" gives "2.5"', async () => {
    const { submitted } = await typeAndSubmit('2,5');
    expect(submitted?.quantity).toBe('2.5'); // К4: „2,5“ ... стойността е "2.5"
  });

  test('К4: "1 000" gives "1000"', async () => {
    const { submitted } = await typeAndSubmit('1 000');
    expect(submitted?.quantity).toBe('1000'); // К4: „1 000“ дава "1000"
  });

  test('К4: "100" gives "100"', async () => {
    const { submitted } = await typeAndSubmit('100');
    expect(submitted?.quantity).toBe('100'); // "Какво правим", DecimalInput: „100“ дава "100"
  });

  test('К4: "0,12345" shows "До 4 знака след запетаята" under the field', async () => {
    const { input } = await typeAndSubmit('0,12345');
    const message = screen.getByText('До 4 знака след запетаята'); // К4
    expect(input.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
