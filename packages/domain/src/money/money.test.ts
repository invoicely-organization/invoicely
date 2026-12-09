// INV-219 К3: the sums of an invoice. The examples are of the task of the sums (INV-165): the value of a line is the
// quantity times the price of a unit, rounded to the cent with the half away from zero; the VAT of a line is its value
// times the rate. The numbers are worked out by hand here, never with the functions under test.
import { describe, expect, test } from 'vitest';
import { formatCents, formatRateBp, lineNetCents, sumCents, vatCentsOf } from './index.ts';

describe('К3: the value of a line is quantity times unit price, to the cent', () => {
  test('К3: 10 × 100 is 1 000,00 € and 1 × 200 is 200,00 € (the lines of the criterion)', () => {
    expect(lineNetCents('10', '100')).toBe(100000);
    expect(lineNetCents('1', '200')).toBe(20000);
  });

  test('К3: 3 × 33.3333 is 99.9999, so 100,00 €', () => {
    expect(lineNetCents('3', '33.3333')).toBe(10000);
  });

  test('К3: half a cent goes up: 1 × 0.005 is 0,01 €', () => {
    expect(lineNetCents('1', '0.005')).toBe(1);
  });

  test('К3: 0.3333 × 0.3333 is 0.11108889, so 0,11 €', () => {
    expect(lineNetCents('0.3333', '0.3333')).toBe(11);
  });

  test('К3: the exact decimal, not a float: 0.1 × 0.15 is 0.015, so 0,02 € (a float gives 0.01)', () => {
    expect(lineNetCents('0.1', '0.15')).toBe(2);
  });

  test('К3: a negative quantity rounds as its positive one, mirrored', () => {
    expect(lineNetCents('-1', '0.005')).toBe(-1);
    expect(lineNetCents('-3', '33.3333')).toBe(-10000);
  });

  test('К3: a text that is not a decimal number is refused', () => {
    expect(() => lineNetCents('1,5', '2')).toThrow();
    expect(() => lineNetCents('', '2')).toThrow();
    expect(() => lineNetCents('1', '0.12345')).toThrow();
  });
});

describe('К3: the VAT of a line is its value times the rate, to the cent', () => {
  test('К3: 20% of 1 000,00 € is 200,00 € and of 200,00 € is 40,00 €', () => {
    expect(vatCentsOf(100000, 2000)).toBe(20000);
    expect(vatCentsOf(20000, 2000)).toBe(4000);
  });

  test('К3: 9% of 100,50 € is 9.045, so 9,05 €', () => {
    expect(vatCentsOf(10050, 900)).toBe(905);
  });

  test('К3: 20% of 0,02 € is 0.4 of a cent, so 0', () => {
    expect(vatCentsOf(2, 2000)).toBe(0);
  });

  test('К3: a supply without a rate has no VAT', () => {
    expect(vatCentsOf(100000, null)).toBe(0);
    expect(vatCentsOf(100000, 0)).toBe(0);
  });

  test('К3: a negative value rounds as its positive one, mirrored', () => {
    expect(vatCentsOf(-10050, 900)).toBe(-905);
  });
});

describe('К3: a total is the sum of whole cents', () => {
  test('К3: 1 000,00 € and 200,00 € are 1 200,00 €', () => {
    expect(sumCents([100000, 20000])).toBe(120000);
    expect(sumCents([])).toBe(0);
  });

  test('К3: a sum that is not whole cents is refused', () => {
    expect(() => sumCents([1.5])).toThrow();
  });
});

describe('formatCents: a sum as an issued document prints it (INV-219 К6)', () => {
  test('К6: 144000 cents are "1 440,00"', () => {
    expect(formatCents(144000)).toBe('1 440,00');
  });

  test('thousands are apart by a space, the cents by a comma', () => {
    expect(formatCents(0)).toBe('0,00');
    expect(formatCents(5)).toBe('0,05');
    expect(formatCents(99999)).toBe('999,99');
    expect(formatCents(123456789)).toBe('1 234 567,89');
    expect(formatCents(-905)).toBe('-9,05');
  });

  test('a number that is not whole cents is refused', () => {
    expect(() => formatCents(1.5)).toThrow();
  });
});

describe('formatRateBp: a rate as a document prints it', () => {
  test('2000 is "20%", 900 is "9%", 0 is "0%"', () => {
    expect(formatRateBp(2000)).toBe('20%');
    expect(formatRateBp(900)).toBe('9%');
    expect(formatRateBp(0)).toBe('0%');
  });

  test('a rate with a fraction keeps it: 950 is "9,5%", 925 is "9,25%"', () => {
    expect(formatRateBp(950)).toBe('9,5%');
    expect(formatRateBp(925)).toBe('9,25%');
  });

  test('a negative or a broken rate is refused', () => {
    expect(() => formatRateBp(-100)).toThrow();
    expect(() => formatRateBp(20.5)).toThrow();
  });
});
