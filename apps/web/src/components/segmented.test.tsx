// @vitest-environment jsdom
// INV-215 К4, К5, К6: Segmented, one pill of two or three parts (prototype invoicly-ui/src/ui/Segmented; HTML prototype
// `.seg`, `.tabs`). The default is a group of aria-pressed buttons, „табове“ a tablist with the arrow keys of
// Segmented.tsx of the prototype. The look (black chosen part, grey tabs, equal widths) is checked in a browser, in
// e2e/filter-components-browser.test.mjs.
//
// Contract this test assumes: apps/web/src/components/segmented.tsx exports `Segmented<T extends string>` with
// `options: { value: T; label: string; disabled?: boolean }[]`, `value: T`, `onValueChange(value: T)`, `label` (the
// name of the group for a screen reader), `variant?: 'default' | 'tabs'`, `wide?: boolean`, `disabled?: boolean` and,
// for the tabs, `panelId?(value: T): string`.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Segmented, type SegmentedOption } from './segmented';

afterEach(cleanup);

type Kind = 'expense' | 'income';
const KINDS: readonly SegmentedOption<Kind>[] = [
  { value: 'expense', label: 'Разход' },
  { value: 'income', label: 'Приход' },
];

type View = 'documents' | 'bank' | 'payments' | 'more';
const VIEWS: readonly SegmentedOption<View>[] = [
  { value: 'documents', label: 'Документи' },
  { value: 'bank', label: 'Банка' },
  { value: 'payments', label: 'Плащания', disabled: true },
  { value: 'more', label: 'Още' },
];

// The tabs keep their choice, as a screen would; `onValueChange` stays a spy.
function Tabs(props: { readonly start: View; readonly onValueChange: (v: View) => void }) {
  const [value, setValue] = useState<View>(props.start);
  return (
    <Segmented
      variant="tabs"
      label="Изглед"
      options={VIEWS}
      value={value}
      onValueChange={(next) => {
        props.onValueChange(next);
        setValue(next);
      }}
      panelId={(v) => `panel-${v}`}
    />
  );
}

describe('К4: Segmented with „Разход“ and „Приход“', () => {
  test('К4: one group named from outside; „Разход“ is chosen (aria-pressed="true"), „Приход“ is not', () => {
    render(<Segmented label="Вид на документа" options={KINDS} value="expense" onValueChange={vi.fn()} />);
    const group = screen.getByRole('group', { name: 'Вид на документа' });
    const parts = Array.from(group.querySelectorAll('button'));
    expect(parts.map((b) => b.textContent)).toEqual(['Разход', 'Приход']);
    expect(screen.getByRole('button', { name: 'Разход' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Приход' }).getAttribute('aria-pressed')).toBe('false');
  });

  test('К4: a click on „Приход“ calls the change with its value', () => {
    const onValueChange = vi.fn();
    render(<Segmented label="Вид на документа" options={KINDS} value="expense" onValueChange={onValueChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Приход' }));
    expect(onValueChange).toHaveBeenCalledWith('income');
  });

  test('К4: a disabled part takes no click', () => {
    const onValueChange = vi.fn();
    render(
      <Segmented
        label="Вид на документа"
        options={[KINDS[0] as SegmentedOption<Kind>, { value: 'income', label: 'Приход', disabled: true }]}
        value="expense"
        onValueChange={onValueChange}
      />,
    );
    const income = screen.getByRole('button', { name: 'Приход' });
    expect(income.hasAttribute('disabled')).toBe(true);
    fireEvent.click(income);
    expect(onValueChange).not.toHaveBeenCalled();
  });
});

describe('К5: Segmented as „табове“', () => {
  test('К5: the parts are role="tab" in a role="tablist" with its name; the chosen one has aria-selected="true"', () => {
    render(<Tabs start="bank" onValueChange={vi.fn()} />);
    const list = screen.getByRole('tablist', { name: 'Изглед' });
    expect(Array.from(list.querySelectorAll('[role="tab"]')).map((t) => t.textContent)).toEqual([
      'Документи',
      'Банка',
      'Плащания',
      'Още',
    ]);
    expect(screen.getByRole('tab', { name: 'Банка' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Документи' }).getAttribute('aria-selected')).toBe('false');
    expect(screen.getByRole('tab', { name: 'Банка' }).getAttribute('aria-controls')).toBe('panel-bank');
    // Only the chosen tab is in the order of Tab; the arrows move inside.
    expect(screen.getByRole('tab', { name: 'Банка' }).tabIndex).toBe(0);
    expect(screen.getByRole('tab', { name: 'Документи' }).tabIndex).toBe(-1);
  });

  test('К5: ArrowRight moves the choice and the focus, skips the disabled part, and goes from the last to the first', () => {
    const onValueChange = vi.fn();
    render(<Tabs start="bank" onValueChange={onValueChange} />);
    screen.getByRole('tab', { name: 'Банка' }).focus();
    act(() => {
      fireEvent.keyDown(screen.getByRole('tab', { name: 'Банка' }), { key: 'ArrowRight' });
    });
    const more = screen.getByRole('tab', { name: 'Още' }); // „Плащания“ is disabled and skipped
    expect(more.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(more);
    expect(onValueChange).toHaveBeenLastCalledWith('more');
    act(() => {
      fireEvent.keyDown(more, { key: 'ArrowRight' });
    });
    const first = screen.getByRole('tab', { name: 'Документи' });
    expect(first.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(first);
  });

  test('К5: ArrowLeft goes from the first to the last, Home to the first and End to the last', () => {
    const onValueChange = vi.fn();
    render(<Tabs start="documents" onValueChange={onValueChange} />);
    const first = screen.getByRole('tab', { name: 'Документи' });
    first.focus();
    act(() => {
      fireEvent.keyDown(first, { key: 'ArrowLeft' });
    });
    const last = screen.getByRole('tab', { name: 'Още' });
    expect(last.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(last);
    act(() => {
      fireEvent.keyDown(last, { key: 'Home' });
    });
    expect(first.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(first);
    act(() => {
      fireEvent.keyDown(first, { key: 'End' });
    });
    expect(last.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(last);
    expect(onValueChange.mock.calls.map(([v]) => v)).toEqual(['more', 'documents', 'more']);
  });

  test('К5: ArrowLeft skips the disabled part too', () => {
    render(<Tabs start="more" onValueChange={vi.fn()} />);
    const more = screen.getByRole('tab', { name: 'Още' });
    more.focus();
    act(() => {
      fireEvent.keyDown(more, { key: 'ArrowLeft' });
    });
    expect(screen.getByRole('tab', { name: 'Банка' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Плащания' }).getAttribute('aria-selected')).toBe('false');
  });

  test('К5: in the default variant the arrows change nothing (the parts are buttons in the order of Tab)', () => {
    const onValueChange = vi.fn();
    render(<Segmented label="Вид на документа" options={KINDS} value="expense" onValueChange={onValueChange} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Разход' }), { key: 'ArrowRight' });
    expect(onValueChange).not.toHaveBeenCalled();
  });
});

describe('К6: the wide Segmented', () => {
  test('К6: it takes the whole width and every part takes an equal share', () => {
    render(<Segmented wide label="Вид на документа" options={KINDS} value="expense" onValueChange={vi.fn()} />);
    const group = screen.getByRole('group', { name: 'Вид на документа' });
    expect(group.className.split(/\s+/)).toContain('w-full');
    for (const part of Array.from(group.querySelectorAll('button'))) {
      expect(part.className.split(/\s+/)).toContain('flex-1');
    }
  });
});
