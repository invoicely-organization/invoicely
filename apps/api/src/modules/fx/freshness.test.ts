// When the table of the rates is known to hold everything the ECB published up to a date, and when a load is worth
// trying: the moments are written by hand around 16.12.2026 12:00.
import { describe, expect, test } from 'vitest';
import { FAILED_LOAD_REMEMBERED_MS, FRESH_MS, knowsRatesUpTo, reachesBack, shouldLoad } from './freshness.js';

const NOW = Date.parse('2026-12-16T10:00:00Z');
const NEVER = { loadedAt: null, failedAt: null };
// A table that holds the rates from the first day they are kept for (2.12.2024, the first working day from 1.12.2024).
const upTo = (latest: string) => ({ earliest: '2024-12-02', latest });
const EMPTY = { earliest: null, latest: null };

describe('the table is known to hold every rate published up to a date', () => {
  test('when it has a rate of that day or of a later one, whatever was loaded', () => {
    expect(knowsRatesUpTo('2026-12-15', upTo('2026-12-15'), NEVER, NOW)).toBe(true);
    expect(knowsRatesUpTo('2026-12-10', upTo('2026-12-15'), NEVER, NOW)).toBe(true);
  });

  test('when it was loaded in the last ten minutes: today before the ECB publishes, yesterday is all there is', () => {
    expect(knowsRatesUpTo('2026-12-16', upTo('2026-12-15'), { loadedAt: NOW - FRESH_MS + 1, failedAt: null }, NOW)).toBe(true);
  });

  test('not when it is empty or ends before the date and the last load is old or never was', () => {
    expect(knowsRatesUpTo('2026-12-16', EMPTY, NEVER, NOW)).toBe(false);
    expect(knowsRatesUpTo('2026-12-16', upTo('2026-12-15'), { loadedAt: NOW - FRESH_MS, failedAt: null }, NOW)).toBe(false);
  });

  test('not after a load that failed: the rate is missing, never an old one', () => {
    expect(knowsRatesUpTo('2026-12-16', upTo('2026-12-01'), { loadedAt: null, failedAt: NOW - 1000 }, NOW)).toBe(false);
  });
});

describe('the table reaches back to the first day rates are kept for', () => {
  test('when its first rate is of the first week from 1.12.2024', () => {
    expect(reachesBack('2024-12-02')).toBe(true);
    expect(reachesBack('2024-12-07')).toBe(true);
  });

  test('not when it is empty, or was filled from 1.1.2026 as before 18.12.2026', () => {
    expect(reachesBack(null)).toBe(false);
    expect(reachesBack('2026-01-02')).toBe(false);
  });

  test('a table filled from 1.1.2026 knows the days from its first one, and a day of 2025 only after a load', () => {
    const from2026 = { earliest: '2026-01-02', latest: '2026-12-15' };
    expect(knowsRatesUpTo('2026-06-15', from2026, NEVER, NOW)).toBe(true);
    expect(knowsRatesUpTo('2025-06-16', from2026, NEVER, NOW)).toBe(false);
    expect(shouldLoad('2025-06-16', from2026, NEVER, NOW)).toBe(true);
    expect(knowsRatesUpTo('2025-06-16', from2026, { loadedAt: NOW - 1000, failedAt: null }, NOW)).toBe(true);
  });

  test('a day before the first one is known once the table reaches back: it has no rate, by design', () => {
    expect(knowsRatesUpTo('2024-11-29', upTo('2026-12-15'), NEVER, NOW)).toBe(true);
  });
});

describe('a load is tried', () => {
  test('when the table is not known to reach the date', () => {
    expect(shouldLoad('2026-12-16', upTo('2026-12-15'), NEVER, NOW)).toBe(true);
  });

  test('not when it is known to', () => {
    expect(shouldLoad('2026-12-15', upTo('2026-12-15'), NEVER, NOW)).toBe(false);
  });

  test('not for a while after a load failed, so the requests do not each wait for an ECB that is down', () => {
    expect(shouldLoad('2026-12-16', upTo('2026-12-15'), { loadedAt: null, failedAt: NOW - 1000 }, NOW)).toBe(false);
    expect(shouldLoad('2026-12-16', upTo('2026-12-15'), { loadedAt: null, failedAt: NOW - FAILED_LOAD_REMEMBERED_MS + 1 }, NOW)).toBe(false);
  });

  test('again once the failure is old', () => {
    expect(shouldLoad('2026-12-16', upTo('2026-12-15'), { loadedAt: null, failedAt: NOW - FAILED_LOAD_REMEMBERED_MS }, NOW)).toBe(true);
  });

  test('a failure older than a later success does not matter', () => {
    expect(shouldLoad('2026-12-16', upTo('2026-12-15'), { loadedAt: NOW - FRESH_MS, failedAt: NOW - FAILED_LOAD_REMEMBERED_MS - 1 }, NOW)).toBe(true);
  });
});
