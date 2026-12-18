// The sums of an invoice. The value of a line is the quantity times the price of a unit, rounded to the cent with the
// half away from zero; the VAT of a line is its value times the rate. The numbers are worked out by hand here, never with the functions under test.
import { describe, expect, test } from 'vitest';
import { convertedUnitPrice, crossCentsOf, decimalCents, eurCentsOf, formatCents, formatRateBp, lineNetCents, sumCents, vatCentsOf } from './index.ts';

describe('the value of a line is quantity times unit price, to the cent', () => {
  test('10 × 100 is 1 000,00 € and 1 × 200 is 200,00 € (the lines of the criterion)', () => {
    expect(lineNetCents('10', '100')).toBe(100000);
    expect(lineNetCents('1', '200')).toBe(20000);
  });

  test('3 × 33.3333 is 99.9999, so 100,00 €', () => {
    expect(lineNetCents('3', '33.3333')).toBe(10000);
  });

  test('half a cent goes up: 1 × 0.005 is 0,01 €', () => {
    expect(lineNetCents('1', '0.005')).toBe(1);
  });

  test('0.3333 × 0.3333 is 0.11108889, so 0,11 €', () => {
    expect(lineNetCents('0.3333', '0.3333')).toBe(11);
  });

  test('the exact decimal, not a float: 0.1 × 0.15 is 0.015, so 0,02 € (a float gives 0.01)', () => {
    expect(lineNetCents('0.1', '0.15')).toBe(2);
  });

  test('a negative quantity rounds as its positive one, mirrored', () => {
    expect(lineNetCents('-1', '0.005')).toBe(-1);
    expect(lineNetCents('-3', '33.3333')).toBe(-10000);
  });

  test('a text that is not a decimal number is refused', () => {
    expect(() => lineNetCents('1,5', '2')).toThrow();
    expect(() => lineNetCents('', '2')).toThrow();
    expect(() => lineNetCents('1', '0.12345')).toThrow();
  });
});

describe('the VAT of a line is its value times the rate, to the cent', () => {
  test('20% of 1 000,00 € is 200,00 € and of 200,00 € is 40,00 €', () => {
    expect(vatCentsOf(100000, 2000)).toBe(20000);
    expect(vatCentsOf(20000, 2000)).toBe(4000);
  });

  test('9% of 100,50 € is 9.045, so 9,05 €', () => {
    expect(vatCentsOf(10050, 900)).toBe(905);
  });

  test('20% of 0,02 € is 0.4 of a cent, so 0', () => {
    expect(vatCentsOf(2, 2000)).toBe(0);
  });

  test('a supply without a rate has no VAT', () => {
    expect(vatCentsOf(100000, null)).toBe(0);
    expect(vatCentsOf(100000, 0)).toBe(0);
  });

  test('a negative value rounds as its positive one, mirrored', () => {
    expect(vatCentsOf(-10050, 900)).toBe(-905);
  });
});

describe('a total is the sum of whole cents', () => {
  test('1 000,00 € and 200,00 € are 1 200,00 €', () => {
    expect(sumCents([100000, 20000])).toBe(120000);
    expect(sumCents([])).toBe(0);
  });

  test('a sum that is not whole cents is refused', () => {
    expect(() => sumCents([1.5])).toThrow();
  });
});

describe('formatCents: a sum as an issued document prints it', () => {
  test('144000 cents are "1 440,00"', () => {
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

describe('eurCentsOf: a sum in another currency in euro, by a rate of units of the currency for one euro', () => {
  test('2 800,00 USD at 1.0733 USD for a euro are 2 608,78 € (2 608,7767…)', () => {
    expect(eurCentsOf(280_000, '1.0733')).toBe(260_878);
  });

  test('the half cent goes away from zero, for a sum with a minus too: 0,03 at 2 are 0,02 and -0,03 are -0,02', () => {
    expect(eurCentsOf(3, '2')).toBe(2);
    expect(eurCentsOf(-3, '2')).toBe(-2);
  });

  test('a rate under one makes the sum larger: 100,00 GBP at 0.83685 are 119,50 € (119,4957…)', () => {
    expect(eurCentsOf(10_000, '0.83685')).toBe(11_950);
  });

  test('a rate with six decimals is read whole: 1 000 000,00 at 1.000001 are 999 999,00 €', () => {
    expect(eurCentsOf(100_000_000, '1.000001')).toBe(99_999_900);
  });

  test('a rate of zero, a negative one and a text that is not a rate are refused', () => {
    expect(() => eurCentsOf(100, '0')).toThrow();
    expect(() => eurCentsOf(100, '-1.07')).toThrow();
    expect(() => eurCentsOf(100, '1,07')).toThrow();
  });
});

describe('crossCentsOf: a sum in one currency in another, through the euro, rounded once', () => {
  test('240,00 USD at 1,1753 are 399,39 лв. by the fixed 1,95583; 100,05 USD are 166,49 лв.', () => {
    // 240 × 1,95583 / 1,1753 = 399,3867…; 100,05 × 1,95583 / 1,1753 = 166,4943…
    expect(crossCentsOf(24000, '1.1753', '1.95583')).toBe(39939);
    expect(crossCentsOf(10005, '1.175300', '1.95583')).toBe(16649);
  });

  test('a credit note is with a minus, rounded away from zero like a sum', () => {
    expect(crossCentsOf(-10005, '1.1753', '1.95583')).toBe(-16649);
  });
});

describe('decimalCents: a sum as a file carries it', () => {
  test('two digits after the point, no spaces: 2,97 € is "2.97", 1 440,00 € is "1440.00", 5 cents "0.05", minus 9,05 € "-9.05"', () => {
    expect([297, 144000, 5, -905].map(decimalCents)).toEqual(['2.97', '1440.00', '0.05', '-9.05']);
  });
});

describe('convertedUnitPrice: a price of a unit in another currency, through the euro', () => {
  test('50 GBP at 0.8452 GBP for a euro are 59,1576… €, so 59,16 €', () => {
    expect(convertedUnitPrice('50', '0.8452', null)).toBe('59.16');
  });

  test('290 € at 1.0968 USD for a euro are 318,072 USD, so 318,07 USD', () => {
    expect(convertedUnitPrice('290.00', null, '1.0968')).toBe('318.07');
  });

  test('GBP to USD goes through the euro: 100 GBP at 0.8452 and 1.0968 are 129,7681… USD, so 129,77 USD', () => {
    expect(convertedUnitPrice('100', '0.8452', '1.0968')).toBe('129.77');
  });

  test('a price with four decimals keeps four: 0.0125 GBP at 0.8452 are 0,014789… €, so 0,0148 €', () => {
    expect(convertedUnitPrice('0.0125', '0.8452', null)).toBe('0.0148');
  });

  test('the half goes up: 1 at 2 for a euro into the euro is 0,50; 0.01 at 2 is 0,005, so 0,01', () => {
    expect(convertedUnitPrice('1', '2', null)).toBe('0.50');
    expect(convertedUnitPrice('0.01', '2', null)).toBe('0.01');
  });
});
