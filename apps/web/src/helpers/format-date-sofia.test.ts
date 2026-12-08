// INV-161 К4, К7: "Зададен на 01.12.2026" is `startNumberSetAt` through helpers/date, the day in Bulgaria (Agent notes).
// ADR-001 §6: the tests of helpers/date run in Europe/Sofia and America/Los_Angeles and pass the change to winter time
// on 25.10.2026.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/helpers/date/index.ts exports `formatDateSofia(moment: string): string`: an ISO moment with a time zone
//   (ADR-002 §8) -> the day in Sofia as "dd.mm.yyyy" (ADR-001 §7, without "г.").
// - The time zone is switched with process.env.TZ (Node applies it at once); each zone checks that it took effect.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { formatDateSofia } from './date';

const ZONES = [
  { tz: 'Europe/Sofia', offsetOn31Oct: -120 },
  { tz: 'America/Los_Angeles', offsetOn31Oct: 420 },
] as const;

describe.each(ZONES)('formatDateSofia in $tz', ({ tz, offsetOn31Oct }) => {
  const before = process.env['TZ'];
  beforeAll(() => {
    process.env['TZ'] = tz;
  });
  afterAll(() => {
    if (before === undefined) delete process.env['TZ'];
    else process.env['TZ'] = before;
  });

  test('the time zone of the run took effect', () => {
    expect(new Date(2026, 9, 31).getTimezoneOffset()).toBe(offsetOn31Oct);
  });

  test.each([
    // К4: the moment of the INV-160 mock; 10:05 in Sofia.
    ['2026-12-01T08:05:00Z', '01.12.2026'],
    // К4, Agent notes "час в България": 22:30 UTC is 00:30 the next day in Sofia (UTC+2).
    ['2026-11-30T22:30:00Z', '01.12.2026'],
    // ADR-001 §7, "Момент": "2026-11-25T12:05:00Z" is 25.11.2026, 14:05 in Bulgaria; the day is 25.11.2026.
    ['2026-11-25T12:05:00Z', '25.11.2026'],
    // ADR-001 §6, 25.10.2026: before the change Sofia is UTC+3, so 21:30 UTC on 24.10 is 00:30 on 25.10.
    ['2026-10-24T21:30:00Z', '25.10.2026'],
    // ADR-001 §6, 25.10.2026: after the change (04:00 -> 03:00) Sofia is UTC+2, so 21:30 UTC is 23:30 on 25.10.
    ['2026-10-25T21:30:00Z', '25.10.2026'],
  ])('К4: %s is shown as "%s"', (moment, day) => {
    expect(formatDateSofia(moment)).toBe(day);
  });
});
