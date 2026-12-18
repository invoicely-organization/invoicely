// The rate of a currency for a date: the last one the ECB published on that date or before it (ЗДДС чл. 26, ал. 6). The
// rates are the ones the ECB published for the dollar and the pound in December 2026: no rate on a Saturday or a Sunday.
import { describe, expect, test } from 'vitest';
import { type PublishedRate, rateOn } from './index.ts';

const TODAY = '2026-12-16';
const ecb = (currency: string, date: string, rate: string): PublishedRate => ({ currency, date, rate, source: 'ecb' });
const PUBLISHED: readonly PublishedRate[] = [
  ecb('USD', '2026-12-15', '1.0733'),
  ecb('GBP', '2026-12-15', '0.83685'),
  ecb('USD', '2026-12-14', '1.0754'),
  ecb('USD', '2026-12-11', '1.082'),
  ecb('GBP', '2026-12-11', '0.83505'),
  ecb('USD', '2026-12-10', '1.0855'),
];

describe('the rate of a currency for a date', () => {
  test('a day the ECB published on has the rate of that day: Monday 14.12.2026 is 1.0754', () => {
    expect(rateOn(PUBLISHED, { currency: 'USD', date: '2026-12-14', today: TODAY })).toEqual(ecb('USD', '2026-12-14', '1.0754'));
  });

  test('Saturday 12.12 and Sunday 13.12.2026 have the rate of Friday 11.12, not the one of the Monday after', () => {
    expect(rateOn(PUBLISHED, { currency: 'USD', date: '2026-12-12', today: TODAY })).toEqual(ecb('USD', '2026-12-11', '1.082'));
    expect(rateOn(PUBLISHED, { currency: 'USD', date: '2026-12-13', today: TODAY })).toEqual(ecb('USD', '2026-12-11', '1.082'));
  });

  test('today before the ECB has published has the rate of the day before: 16.12.2026 is the 1.0733 of 15.12', () => {
    expect(rateOn(PUBLISHED, { currency: 'USD', date: TODAY, today: TODAY })).toEqual(ecb('USD', '2026-12-15', '1.0733'));
  });

  test('each currency has its own: the pound on 14.12.2026 is still the 0.83505 of Friday', () => {
    expect(rateOn(PUBLISHED, { currency: 'GBP', date: '2026-12-14', today: TODAY })).toEqual(ecb('GBP', '2026-12-11', '0.83505'));
  });

  test('the order the rates come in does not matter', () => {
    expect(rateOn([...PUBLISHED].reverse(), { currency: 'USD', date: '2026-12-13', today: TODAY })).toEqual(ecb('USD', '2026-12-11', '1.082'));
  });
});

describe('no rate', () => {
  test('a date in the future has none yet, though rates before it are there', () => {
    expect(rateOn(PUBLISHED, { currency: 'USD', date: '2026-12-17', today: TODAY })).toBeNull();
  });

  test('a date before every rate there is has none', () => {
    expect(rateOn(PUBLISHED, { currency: 'USD', date: '2026-12-09', today: TODAY })).toBeNull();
  });

  test('a currency the ECB does not publish has none', () => {
    expect(rateOn(PUBLISHED, { currency: 'XAF', date: '2026-12-14', today: TODAY })).toBeNull();
  });

  test('the lev is never looked up: 1,95583 leva for a euro on any date, before the ECB stopped publishing it, after it and in the future', () => {
    for (const date of ['2025-12-17', '2026-12-14', '2027-03-01']) {
      expect(rateOn(PUBLISHED, { currency: 'BGN', date, today: TODAY })).toEqual({ currency: 'BGN', date, rate: '1.95583', source: 'fixed' });
    }
  });

  test('the euro has no rate: it is not turned into itself', () => {
    expect(rateOn(PUBLISHED, { currency: 'EUR', date: '2026-12-14', today: TODAY })).toBeNull();
  });
});
