// INV-109 К1 (ADR-001 §7 "Формат на български"): a sum of integer cents as text. The examples of К1, exactly as written
// there; the spaces between the thousands and before the sign are no-break spaces (U+00A0), never plain ones.
//
// Contract this test assumes: apps/web/src/helpers/money.ts exports `formatMoney(cents, currency)`.
import { expect, test } from 'vitest';
import { formatMoney, formatUnitPrice, unitPriceWithCents } from './money';

const NBSP = '\u00a0';
// The text of the criterion with its spaces as no-break spaces.
const nb = (text: string) => text.replaceAll(' ', NBSP);

test.each([
  [116000, 'EUR', '1 160,00 €'],
  [50, 'EUR', '0,50 €'],
  [15234017, 'EUR', '152 340,17 €'],
  [-20000, 'EUR', '-200,00 €'],
  [0, 'EUR', '0,00 €'],
  [100000, 'USD', '1 000,00 USD'],
])('К1: formatMoney(%i, "%s") is „%s“', (cents, currency, shown) => {
  expect(formatMoney(cents, currency)).toBe(nb(shown));
});

test('К1: the spaces are no-break: no plain space anywhere, also at 4 digits (1 160, not 1160)', () => {
  for (const cents of [116000, 50, 15234017, -20000, 0]) expect(formatMoney(cents, 'EUR')).not.toContain(' ');
  expect(formatMoney(100000, 'USD')).not.toContain(' ');
  expect(formatMoney(116000, 'EUR')).toMatch(/^1\u00a0160,00\u00a0€$/);
});

test('К1: the minus stands right before the number, also below one euro', () => {
  expect(formatMoney(-5, 'EUR')).toBe(nb('-0,05 €'));
  expect(formatMoney(-123456789, 'EUR')).toBe(nb('-1 234 567,89 €'));
});

test('К1: a sum that is not an integer number of cents is refused, never rounded', () => {
  expect(() => formatMoney(1.5, 'EUR')).toThrow(RangeError);
  expect(() => formatMoney(Number.NaN, 'EUR')).toThrow(RangeError);
});

// INV-224 К2 (the task, "Цената се показва ... с 2 знака, а ако има повече (0,1234), всичките"): the price of a unit is
// text with a decimal point and up to 4 decimals (ADR-003 §1), shown without arithmetic.
test.each([
  ['100', '100,00 €'],
  ['1000', '1 000,00 €'],
  ['25.5', '25,50 €'],
  ['60.00', '60,00 €'],
  ['0.1234', '0,1234 €'],
  ['12345678.123', '12 345 678,123 €'],
  ['0', '0,00 €'],
])('INV-224 К2: formatUnitPrice("%s") is „%s“', (price, shown) => {
  expect(formatUnitPrice(price)).toBe(nb(shown));
});

test('INV-224 К2: a price that is not a number of the contract is refused, never guessed', () => {
  expect(() => formatUnitPrice('1,5')).toThrow(RangeError);
  expect(() => formatUnitPrice('')).toThrow(RangeError);
});

test('unitPriceWithCents: the price of a field has its cents and is never rounded; another text stays', () => {
  expect(unitPriceWithCents('200')).toBe('200.00');
  expect(unitPriceWithCents('0.5')).toBe('0.50');
  expect(unitPriceWithCents('0.1234')).toBe('0.1234');
  expect(unitPriceWithCents('abc')).toBe('abc');
});
