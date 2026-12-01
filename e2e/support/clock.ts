// INV-94 К10, К11: the clock of the local stack. The api takes the time from one place, which in the test stack starts
// at 30.11.2026, 10:00 Sofia time and can be set and moved through routes that exist only in the test stack:
//   GET  /api/v1/test/clock                        -> 200 { "now": "<ISO 8601>" }
//   POST /api/v1/test/clock { "now": "<ISO>" }     -> 200 { "now": ... }   sets the time; it keeps running from there
//   POST /api/v1/test/clock { "advanceMs": 300000 } -> 200 { "now": ... }  moves it forward
// No login is needed for them. Without the test-stack setting (staging, production) they answer 404 (К11).
// The browser follows through Playwright's page.clock.
import type { Page } from '@playwright/test';
import { apiUrl } from './env';

// 30.11.2026, 10:00 in Sofia is 08:00 UTC (EET, UTC+2 in November).
export const DEFAULT_NOW = '2026-11-30T08:00:00.000Z';

const CLOCK = '/api/v1/test/clock';

async function read(res: Response, what: string): Promise<Date> {
  const text = await res.text();
  if (res.status !== 200) throw new Error(`${what}: HTTP ${res.status} ${text.slice(0, 300)} (the test clock of the api)`);
  const body = JSON.parse(text) as { now?: unknown };
  if (typeof body.now !== 'string' || Number.isNaN(Date.parse(body.now))) {
    throw new Error(`${what}: no ISO "now" in ${text.slice(0, 300)}`);
  }
  return new Date(body.now);
}

export async function apiNow(): Promise<Date> {
  return read(await fetch(`${apiUrl()}${CLOCK}`), `GET ${CLOCK}`);
}

async function post(body: object): Promise<Date> {
  const res = await fetch(`${apiUrl()}${CLOCK}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return read(res, `POST ${CLOCK}`);
}

// A Sofia wall time ('2026-11-30T10:00') as an instant.
export function sofia(local: string): Date {
  const guess = new Date(`${local.length === 16 ? `${local}:00` : local}Z`);
  for (const offsetH of [2, 3]) {
    const d = new Date(guess.getTime() - offsetH * 3_600_000);
    const shown = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).format(d).replace(' ', 'T');
    if (shown === guess.toISOString().slice(0, 19)) return d;
  }
  throw new Error(`not a Sofia wall time: ${local}`);
}

export async function browserNow(page: Page): Promise<Date> {
  return new Date(await page.evaluate(() => Date.now()));
}

export interface Clock {
  now(): Promise<Date>;
  // "днес е 30.11.2026, 10:00": the api and the browser see this instant, and the clock runs on from it.
  set(at: Date): Promise<void>;
  // "мести с 5 минути": everyone sees the new time.
  advance(ms: number): Promise<void>;
}

export function stackClock(page: Page): Clock {
  return {
    now: apiNow,
    async set(at) {
      await post({ now: at.toISOString() });
      await page.clock.setSystemTime(at);
    },
    async advance(ms) {
      await post({ advanceMs: ms });
      await page.clock.fastForward(ms);
    },
  };
}
