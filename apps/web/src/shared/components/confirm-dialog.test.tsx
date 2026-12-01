// @vitest-environment jsdom
// INV-111 К10: ConfirmDialog asks a question, has the action button and "Откажи", keeps the focus inside, closes with Esc
// without the action, gives the focus back to the button that opened it, and a double click runs the action once
// (ADR-001 §11, §16). The real Tab of a browser is tested again in e2e/form-organisms-browser.test.mjs.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/shared/components/index.ts exports `ConfirmDialog`, controlled: `open: boolean`,
//   `onOpenChange(open: boolean)`, `title: string`, `description?: string`, `actionLabel: string` and
//   `onConfirm: () => void | Promise<unknown>`. "Откажи" is its own text. While the promise of onConfirm is pending,
//   another click on the action does not call it again.
// - The open dialog has role "dialog" or "alertdialog".
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Button } from '../ui/button';
import { ConfirmDialog } from './index';

afterEach(cleanup);

function IssueHarness(props: { readonly onConfirm: () => void | Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button onClick={() => setOpen(true)}>Издай фактура 0000000417</Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Да издам ли фактура 0000000417 на Климатех ООД?"
        description="След издаването номерът не може да се използва повторно."
        actionLabel="Издай"
        onConfirm={props.onConfirm}
      />
    </div>
  );
}

const dialog = () => screen.queryByRole('alertdialog') ?? screen.getByRole('dialog');

async function openDialog(onConfirm: () => void | Promise<unknown>) {
  render(<IssueHarness onConfirm={onConfirm} />);
  const opener = screen.getByRole('button', { name: 'Издай фактура 0000000417' });
  opener.focus();
  await act(async () => {
    fireEvent.click(opener);
  });
  const box = dialog();
  return { opener, box };
}

const tabbables = (box: HTMLElement) =>
  Array.from(box.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]')).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('tabindex') !== '-1',
  );

describe('К10: ConfirmDialog', () => {
  test('К10: the question, the action "Издай" and "Откажи" are in the dialog', async () => {
    const { box } = await openDialog(vi.fn());
    expect(box.textContent).toContain('Да издам ли фактура 0000000417 на Климатех ООД?');
    expect(screen.getByRole('button', { name: 'Издай' })).toBeTruthy(); // "Какво правим": „Издай“
    expect(screen.getByRole('button', { name: 'Откажи' })).toBeTruthy(); // "Какво правим": „Откажи“
  });

  test('К10: Tab and Shift+Tab do not leave the open dialog', async () => {
    const { box } = await openDialog(vi.fn());
    expect(box.contains(document.activeElement)).toBe(true); // the focus goes into the dialog when it opens
    const inside = tabbables(box);
    expect(inside.length).toBeGreaterThanOrEqual(2);
    const first = inside[0];
    const last = inside[inside.length - 1];
    if (first === undefined || last === undefined) throw new Error('no buttons in the dialog');

    last.focus();
    fireEvent.keyDown(last, { key: 'Tab', code: 'Tab' });
    expect(box.contains(document.activeElement)).toBe(true); // К10: Tab не излиза от него

    first.focus();
    fireEvent.keyDown(first, { key: 'Tab', code: 'Tab', shiftKey: true });
    expect(box.contains(document.activeElement)).toBe(true); // К10
  });

  test('К10: Esc closes the dialog without the action, and the focus goes back to the button that opened it', async () => {
    const onConfirm = vi.fn();
    const { opener } = await openDialog(onConfirm);
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', code: 'Escape' });
    });
    await waitFor(() => expect(screen.queryByRole('dialog') ?? screen.queryByRole('alertdialog')).toBeNull()); // К10: Esc го затваря
    expect(onConfirm).not.toHaveBeenCalled(); // К10: без действие
    await waitFor(() => expect(document.activeElement).toBe(opener)); // К10: фокусът се връща на бутона, който го е отворил
  });

  test('К10: "Откажи" closes the dialog without the action and gives the focus back', async () => {
    const onConfirm = vi.fn();
    const { opener } = await openDialog(onConfirm);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Откажи' }));
    });
    await waitFor(() => expect(screen.queryByRole('dialog') ?? screen.queryByRole('alertdialog')).toBeNull());
    expect(onConfirm).not.toHaveBeenCalled(); // "Какво правим": „Откажи“
    await waitFor(() => expect(document.activeElement).toBe(opener)); // К10
  });

  test('К10: a double click on the action calls it once', async () => {
    // The issuing is still running when the second click comes (the answer of the API has not come yet).
    const onConfirm = vi.fn(() => new Promise<void>(() => undefined));
    await openDialog(onConfirm);
    const action = screen.getByRole('button', { name: 'Издай' });
    await act(async () => {
      fireEvent.click(action);
      fireEvent.click(action);
      fireEvent.doubleClick(action);
    });
    expect(onConfirm).toHaveBeenCalledTimes(1); // К10: двоен клик ... вика действието веднъж
  });
});
