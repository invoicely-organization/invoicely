// @vitest-environment jsdom
// INV-215 К9, К10, К11: Popover, the white floating panel under the button that opens it (prototype
// invoicly-ui/src/ui/Popover; HTML prototype `.pop`, `.firm-pop`; A1-tablo--menyu-za-firma.png). It is the shadcn
// `popover` on @radix-ui/react-popover. The look (white, rounded, soft shadow, under the button), the edges of „вляво“
// and „вдясно“ and the narrow window are measured in a browser, in e2e/filter-components-browser.test.mjs.
//
// Contract this test assumes: apps/web/src/components/popover.tsx exports `Popover` (Radix Root), `PopoverTrigger`
// (Radix Trigger, `asChild` around a Button) and `PopoverContent` with `label` (the name of the panel for a screen
// reader) and `align?: 'start' | 'end'` (left and right edges of the button).
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { Button } from './button';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

afterEach(cleanup);

const TRIGGER = 'Всички фирми';
const PANEL = 'Избери фирма';

function FirmMenu(props: { readonly align: 'start' | 'end' }) {
  return (
    <div>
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

async function open(align: 'start' | 'end' = 'end') {
  render(<FirmMenu align={align} />);
  await act(async () => {
    fireEvent.click(trigger());
  });
}

describe('К9: Popover opens under its button', () => {
  test('К9: closed, the panel is not in the page and the button has aria-expanded="false"', () => {
    render(<FirmMenu align="end" />);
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

describe('К10: Popover closes with Esc', () => {
  test('К10: Esc closes it and the focus goes back to the button', async () => {
    await open();
    const active = document.activeElement ?? document.body;
    await act(async () => {
      fireEvent.keyDown(active, { key: 'Escape' });
    });
    expect(panel()).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    // Radix gives the focus back one task after the panel is gone (its FocusScope does it in a setTimeout when it
    // unmounts), as in a browser (e2e/filter-components-browser.test.mjs waits for it too). `act` waits for React
    // only, so right after it the focus is on <body> or already on the button, by chance: wait for it, as
    // confirm-dialog.test.tsx does.
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
  });

  // К10 "Когато кликна извън него, тогава се затваря. Когато кликна вътре, остава отворен": Radix tells a press outside
  // from the pointer events of a real browser, which jsdom does not give, so the clicks outside and inside are made
  // with a real mouse in e2e/filter-components-browser.test.mjs.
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
