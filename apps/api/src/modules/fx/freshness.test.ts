// When the table of the rates is known to hold everything the ECB published up to a date, and when a load is worth
// trying: the moments are written by hand around 16.12.2026 12:00.
import { describe, expect, test } from 'vitest';
import { FAILED_LOAD_REMEMBERED_MS, FRESH_MS, knowsRatesUpTo, shouldLoad } from './freshness.js';

const NOW = Date.parse('2026-12-16T10:00:00Z');
const NEVER = { loadedAt: null, failedAt: null };

describe('the table is known to hold every rate published up to a date', () => {
  test('when it has a rate of that day or of a later one, whatever was loaded', () => {
    expect(knowsRatesUpTo('2026-12-15', '2026-12-15', NEVER, NOW)).toBe(true);
    expect(knowsRatesUpTo('2026-12-10', '2026-12-15', NEVER, NOW)).toBe(true);
  });

  test('when it was loaded in the last ten minutes: today before the ECB publishes, yesterday is all there is', () => {
    expect(knowsRatesUpTo('2026-12-16', '2026-12-15', { loadedAt: NOW - FRESH_MS + 1, failedAt: null }, NOW)).toBe(true);
  });

  test('not when it is empty or ends before the date and the last load is old or never was', () => {
    expect(knowsRatesUpTo('2026-12-16', null, NEVER, NOW)).toBe(false);
    expect(knowsRatesUpTo('2026-12-16', '2026-12-15', { loadedAt: NOW - FRESH_MS, failedAt: null }, NOW)).toBe(false);
  });

  test('not after a load that failed: the rate is missing, never an old one', () => {
    expect(knowsRatesUpTo('2026-12-16', '2026-12-01', { loadedAt: null, failedAt: NOW - 1000 }, NOW)).toBe(false);
  });
});

describe('a load is tried', () => {
  test('when the table is not known to reach the date', () => {
    expect(shouldLoad('2026-12-16', '2026-12-15', NEVER, NOW)).toBe(true);
  });

  test('not when it is known to', () => {
    expect(shouldLoad('2026-12-15', '2026-12-15', NEVER, NOW)).toBe(false);
  });

  test('not for a while after a load failed, so the requests do not each wait for an ECB that is down', () => {
    expect(shouldLoad('2026-12-16', '2026-12-15', { loadedAt: null, failedAt: NOW - 1000 }, NOW)).toBe(false);
    expect(shouldLoad('2026-12-16', '2026-12-15', { loadedAt: null, failedAt: NOW - FAILED_LOAD_REMEMBERED_MS + 1 }, NOW)).toBe(false);
  });

  test('again once the failure is old', () => {
    expect(shouldLoad('2026-12-16', '2026-12-15', { loadedAt: null, failedAt: NOW - FAILED_LOAD_REMEMBERED_MS }, NOW)).toBe(true);
  });

  test('a failure older than a later success does not matter', () => {
    expect(shouldLoad('2026-12-16', '2026-12-15', { loadedAt: NOW - FRESH_MS, failedAt: NOW - FAILED_LOAD_REMEMBERED_MS - 1 }, NOW)).toBe(true);
  });
});
