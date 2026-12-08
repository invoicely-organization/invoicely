// @vitest-environment jsdom
// INV-84 К5 and К12 on the shared dialog that asks why: "Наред е" opens "Защо е наред?"; an empty reason shows
// "Въведи причина" under the field and calls nothing; with the reason the action gets it trimmed and the dialog closes;
// a double click calls the action once; an error of the api stays in the dialog. The whole path through the api is
// e2e/scenarios/inv84-proverki.spec.ts.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ApiError } from '../helpers/api-error';
import { Button } from './button';
import { ReasonDialog } from './reason-dialog';

afterEach(cleanup);

const REASON = 'Клиентът сменя адреса, данните идват след месец'; // К5

function Harness(props: { readonly onConfirm: (reason: string) => Promise<unknown> }) {
  const [reason, setReason] = useState('');
  return (
    <ReasonDialog
      trigger={<Button>Наред е</Button>}
      title="Защо е наред?"
      actionLabel="Наред е"
      maxLength={500}
      reason={reason}
      onReasonChange={setReason}
      onConfirm={props.onConfirm}
    />
  );
}

async function openDialog(onConfirm: (reason: string) => Promise<unknown>) {
  render(<Harness onConfirm={onConfirm} />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Наред е' }));
  });
  const box = screen.getByRole('dialog');
  return { box, field: screen.getByRole('textbox', { name: 'Причина' }), action: () => screen.getAllByRole('button', { name: 'Наред е' }).at(-1) };
}

describe('ReasonDialog (INV-84 К5, К12)', () => {
  test('К5: the dialog asks "Защо е наред?"', async () => {
    const { box } = await openDialog(vi.fn(() => Promise.resolve()));
    expect(box.textContent).toContain('Защо е наред?'); // К5
  });

  test('К5: an empty reason shows "Въведи причина" under the field and calls nothing', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    const { field, action } = await openDialog(onConfirm);
    fireEvent.change(field, { target: { value: '   ' } });
    await act(async () => {
      fireEvent.click(action() ?? field);
    });
    expect(screen.getByText('Въведи причина')).toBeTruthy(); // К5
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(onConfirm).not.toHaveBeenCalled(); // К5: "нищо не се записва"
  });

  test('К5: with a reason the action gets it trimmed and the dialog closes', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    const { field, action } = await openDialog(onConfirm);
    fireEvent.change(field, { target: { value: `  ${REASON} ` } });
    await act(async () => {
      fireEvent.click(action() ?? field);
    });
    expect(onConfirm).toHaveBeenCalledWith(REASON);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  test('К12: a double click calls the action once', async () => {
    const onConfirm = vi.fn(() => new Promise<void>(() => undefined)); // the answer of the api has not come yet
    const { field, action } = await openDialog(onConfirm);
    fireEvent.change(field, { target: { value: REASON } });
    await act(async () => {
      const button = action() ?? field;
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(onConfirm).toHaveBeenCalledTimes(1); // К12: "отхвърлена веднъж"
  });

  test('an error of the api stays in the dialog', async () => {
    const onConfirm = vi.fn(() =>
      Promise.reject(new ApiError({ code: 'VERSION_CONFLICT', status: 409, message: 'Находката е променена. Нищо не е записано.' })),
    );
    const { field, action } = await openDialog(onConfirm);
    fireEvent.change(field, { target: { value: REASON } });
    await act(async () => {
      fireEvent.click(action() ?? field);
    });
    expect(screen.getByRole('alert').textContent).toBe('Находката е променена. Нищо не е записано.');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
