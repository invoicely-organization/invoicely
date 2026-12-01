// @vitest-environment jsdom
// INV-109 К2 (ADR-001 §5, §7 "В колона „Сума, €“"): MoneyCell in a column whose header names the currency shows the sum
// without the sign, on the right, with digits of one width.
//
// Contract this test assumes: shared/components exports `MoneyCell` with `cents`, `currency` and `columnCurrency` (the
// currency the header of the column names); the cell is one element.
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { MoneyCell } from './index';

const NBSP = '\u00a0';
const nb = (text: string) => text.replaceAll(' ', NBSP);

afterEach(() => cleanup());

function cellOf(ui: React.ReactElement): HTMLElement {
  const { container } = render(ui);
  const cell = container.firstElementChild;
  if (!(cell instanceof HTMLElement)) throw new Error('MoneyCell rendered nothing');
  return cell;
}

test('К2: in the column „Сума, €“ 116000 EUR is „1 160,00“ without the sign, on the right, with tabular digits', () => {
  const cell = cellOf(<MoneyCell cents={116000} currency="EUR" columnCurrency="EUR" />);
  expect(cell.textContent).toBe(nb('1 160,00'));
  expect(cell.className).toMatch(/\btext-right\b/);
  expect(cell.className).toMatch(/\btabular-nums\b/);
});

test('К2: outside such a column the sign stays (ADR-001 §7: „1 160,00 €“)', () => {
  expect(cellOf(<MoneyCell cents={116000} currency="EUR" />).textContent).toBe(nb('1 160,00 €'));
});

test('К2: a sum in another currency keeps its code in a column of euro (sums of different currencies are not one column)', () => {
  expect(cellOf(<MoneyCell cents={100000} currency="USD" columnCurrency="EUR" />).textContent).toBe(nb('1 000,00 USD'));
});
