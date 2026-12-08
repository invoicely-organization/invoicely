// @vitest-environment jsdom
// INV-215 К7, К8: SearchField, the search pill with a magnifier on the left and a clear button on the right (HTML
// prototype lines 150–153, `.search`; A1-tablo.png, A1-tablo--tarsene.png). The look (white pill, the dark outline in
// focus) is checked in a browser, in e2e/filter-components-browser.test.mjs.
//
// Contract this test assumes: apps/web/src/components/search-field.tsx exports `SearchField` with `label` (the hint in
// the field and its name for a screen reader), `clearLabel` (the name of the clear button), `onSearch(text: string)`,
// `defaultValue?: string` and `className?: string`. It has no texts of its own.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SearchField } from './search-field';

const LABEL = 'Търси фирма или ЕИК'; // К7
const CLEAR = 'Изчисти търсенето'; // К8

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const field = () => screen.getByRole('searchbox', { name: LABEL }) as HTMLInputElement;
const clearButton = () => screen.queryByRole('button', { name: CLEAR });

// Types `text` one letter at a time, `gap` ms apart, as a person does.
function typeSlowly(input: HTMLInputElement, text: string, gap: number) {
  for (let i = 1; i <= text.length; i += 1) {
    act(() => {
      fireEvent.change(input, { target: { value: text.slice(0, i) } });
    });
    if (i < text.length) {
      act(() => {
        vi.advanceTimersByTime(gap);
      });
    }
  }
}

describe('К7: SearchField', () => {
  test('К7: a field type="search" with „Търси фирма или ЕИК“ as its hint and as its name, a magnifier on its left', () => {
    render(<SearchField label={LABEL} clearLabel={CLEAR} onSearch={vi.fn()} />);
    const input = field();
    expect(input.type).toBe('search');
    expect(input.placeholder).toBe(LABEL);
    expect(input.getAttribute('aria-label')).toBe(LABEL);
    const icon = input.parentElement?.querySelector('svg');
    expect(icon, 'the magnifier is in the pill with the field').toBeTruthy();
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    // The magnifier comes before the field: it is on its left.
    expect(icon && icon.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('К7: the empty field has no clear button', () => {
    render(<SearchField label={LABEL} clearLabel={CLEAR} onSearch={vi.fn()} />);
    expect(clearButton()).toBeNull();
  });
});

describe('К8: SearchField searches 300 ms after the last letter and clears', () => {
  test('К8: typing „фирма“ calls the search once, 300 ms after the last letter, with „фирма“', () => {
    const onSearch = vi.fn();
    render(<SearchField label={LABEL} clearLabel={CLEAR} onSearch={onSearch} />);
    typeSlowly(field(), 'фирма', 120);
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(onSearch).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith('фирма');
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  test('К8: with text in the field there is a clear button named from outside', () => {
    render(<SearchField label={LABEL} clearLabel={CLEAR} onSearch={vi.fn()} defaultValue="Мазо" />);
    expect(field().value).toBe('Мазо');
    expect(clearButton()).toBeTruthy();
    expect(clearButton()?.getAttribute('type')).toBe('button');
  });

  test('К8: a click on it empties the field, searches at once with "" and puts the focus back in the field', () => {
    const onSearch = vi.fn();
    render(<SearchField label={LABEL} clearLabel={CLEAR} onSearch={onSearch} />);
    typeSlowly(field(), 'фирма', 50);
    const clear = clearButton();
    expect(clear).toBeTruthy();
    clear?.focus();
    act(() => {
      if (clear) fireEvent.click(clear);
    });
    expect(field().value).toBe('');
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith('');
    expect(document.activeElement).toBe(field());
    expect(clearButton()).toBeNull();
    // The search for „фирма“ that was still waiting does not come after the clear.
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  test('К8: Esc in the field does the same as the clear button', () => {
    const onSearch = vi.fn();
    render(<SearchField label={LABEL} clearLabel={CLEAR} onSearch={onSearch} defaultValue="Мазо" />);
    const input = field();
    input.focus();
    act(() => {
      fireEvent.keyDown(input, { key: 'Escape' });
    });
    expect(input.value).toBe('');
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith('');
    expect(document.activeElement).toBe(input);
    expect(clearButton()).toBeNull();
  });
});
