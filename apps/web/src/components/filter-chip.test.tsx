// @vitest-environment jsdom
// INV-215 К1, К2: FilterChip, the white pill-button with a label and a count („Разходи 14“) that filters a list
// (prototype invoicly-ui/src/ui/Chip, `.filter`; HTML prototype `.fchip`). The look (white, black when chosen, faded
// when off), the real Enter and Space and the narrow screen (К3) are checked in a browser, in
// e2e/filter-components-browser.test.mjs.
//
// Contract this test assumes: apps/web/src/components/filter-chip.tsx exports `FilterChip`, a <button> that takes the
// props of a button, its label as children, `pressed?: boolean` and `count?: number`.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { FilterChip } from './filter-chip';

afterEach(cleanup);

describe('К1: FilterChip shows its label and its count', () => {
  test('К1: „Разходи“ with the count 14 shows „Разходи“ and „14“ next to it, in digits of one width', () => {
    render(<FilterChip count={14}>Разходи</FilterChip>);
    const chip = screen.getByRole('button', { name: /Разходи/ });
    expect(chip.textContent).toBe('Разходи14');
    const count = Array.from(chip.querySelectorAll('span')).find((el) => el.textContent === '14');
    expect(count, 'the count 14 is its own element next to the label').toBeTruthy();
    expect(count?.className).toContain('tabular-nums'); // К1 "с цифри с еднаква ширина"
  });

  test('К1: without a count only the label is shown', () => {
    render(<FilterChip>Всички</FilterChip>);
    expect(screen.getByRole('button', { name: 'Всички' }).textContent).toBe('Всички');
  });

  test('К1: the count 0 is shown as „0“', () => {
    render(<FilterChip count={0}>Извлечения</FilterChip>);
    expect(screen.getByRole('button', { name: /Извлечения/ }).textContent).toBe('Извлечения0');
  });
});

describe('К2: FilterChip is a toggle button', () => {
  test('К2: the chosen chip has aria-pressed="true", the other one aria-pressed="false"', () => {
    render(
      <div>
        <FilterChip pressed count={14}>
          Разходи
        </FilterChip>
        <FilterChip count={10}>Приходи</FilterChip>
      </div>,
    );
    expect(screen.getByRole('button', { name: /Разходи/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /Приходи/ }).getAttribute('aria-pressed')).toBe('false');
  });

  test('К2: a click calls its action; it is a button that submits nothing', () => {
    const onClick = vi.fn();
    render(<FilterChip onClick={onClick}>Разходи</FilterChip>);
    const chip = screen.getByRole('button', { name: 'Разходи' });
    expect(chip.getAttribute('type')).toBe('button');
    fireEvent.click(chip);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test('К2: the disabled chip takes no click', () => {
    const onClick = vi.fn();
    render(
      <FilterChip disabled onClick={onClick}>
        Разходи
      </FilterChip>,
    );
    const chip = screen.getByRole('button', { name: 'Разходи' });
    expect(chip.hasAttribute('disabled')).toBe(true);
    fireEvent.click(chip);
    expect(onClick).not.toHaveBeenCalled();
  });
});
