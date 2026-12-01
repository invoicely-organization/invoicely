// @vitest-environment jsdom
// INV-215 К9, К10, К11: Popover, the white floating panel under the button that opens it (prototype
// invoicly-ui/src/ui/Popover; HTML prototype `.pop`, `.firm-pop`; A1-tablo--menyu-za-firma.png). It is the shadcn
// `popover` on @radix-ui/react-popover. The look (white, rounded, soft shadow, under the button), the edges of „вляво“
// and „вдясно“ and the narrow window are measured in a browser, in e2e/filter-components-browser.test.mjs.
//
// Contract this test assumes: apps/web/src/shared/ui/popover.tsx exports `Popover` (Radix Root), `PopoverTrigger`
// (Radix Trigger, `asChild` around a Button) and `PopoverContent` with `label` (the name of the panel for a screen
// reader) and `align?: 'start' | 'end'` (left and right edges of the button).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { Button } from './button';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

afterEach(cleanup);

const TRIGGER = 'Всички фирми';
const PANEL = 'Избери фирма';

function FirmMenu(props: { readonly align?: 'start' | 'end' }) {
  return (
    <div>
      <p>Табло</p>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline">{TRIGGER}</Button>
        </PopoverTrigger>
        <PopoverContent label={PANEL} align={props.align}>
          <p>Мазо Трейд ООД</p>
          <Button variant="ghost">Баланс Консулт ООД</Button>
        </PopoverContent>
      </Popover>
    </div>
  );
}

const trigger = () => screen.getByRole('button', { name: TRIGGER });
const panel = () => screen.queryByRole('dialog', { name: PANEL });

// Radix starts listening for a press outside one tick after the panel opens.
async function nextTick() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function open(align?: 'start' | 'end') {
  render(<FirmMenu align={align} />);
  await act(async () => {
    fireEvent.click(trigger());
  });
  await nextTick();
}

describe('К9: Popover opens under its button', () => {
  test('К9: closed, the panel is not in the page and the button has aria-expanded="false"', () => {
    render(<FirmMenu />);
    expect(panel()).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  test('К9: a press on the button shows the panel, named from outside, the focus goes into it and aria-expanded="true"', async () => {
    await open();
    const box = panel();
    expect(box).toBeTruthy();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(box?.contains(document.activeElement)).toBe(true);
    expect(box?.getAttribute('data-side')).toBe('bottom'); // К9 "под него"
  });
});

describe('К10: Popover closes with Esc and with a click outside', () => {
  test('К10: Esc closes it and the focus goes back to the button', async () => {
    await open();
    const active = document.activeElement ?? document.body;
    await act(async () => {
      fireEvent.keyDown(active, { key: 'Escape' });
    });
    expect(panel()).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger());
  });

  test('К10: a click outside closes it', async () => {
    await open();
    await act(async () => {
      fireEvent.pointerDown(screen.getByText('Табло'));
    });
    expect(panel()).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  test('К10: a click inside keeps it open', async () => {
    await open();
    await act(async () => {
      fireEvent.pointerDown(screen.getByText('Мазо Трейд ООД'));
      fireEvent.click(screen.getByText('Мазо Трейд ООД'));
    });
    expect(panel()).toBeTruthy();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
  });
});

describe('К11: Popover is aligned to an edge of its button', () => {
  test('К11: „вляво“ aligns the start (left) edges, „вдясно“ the end (right) edges', async () => {
    await open('start');
    expect(panel()?.getAttribute('data-align')).toBe('start');
    cleanup();
    await open('end');
    expect(panel()?.getAttribute('data-align')).toBe('end');
  });
});
