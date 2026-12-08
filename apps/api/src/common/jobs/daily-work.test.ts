// INV-221 К12 (and the unit side of К6, К8, К11): the work of the day never fails, and a failure in it is in the log
// without personal data. GET /me with it: modules/workspaces/me-daily-work.test.ts. The real queues are in e2e/server-daily.test.mjs and
// e2e/scenarios/inv221-survur.spec.ts.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Clock } from '../clock/index.js';
import { DailyWork } from './daily-work.js';
import { jobLog } from './job-log.js';
import { dailyJobId, type Jobs } from './jobs.js';

const WS_A = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4a01';
const WS_B = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4b01';
// 30.11.2026, 23:30 UTC is already 01.12.2026 in Sofia.
const clockAt = (iso: string): Clock => ({ now: () => new Date(iso) }) as unknown as Clock;
const jobsThat = (sendDaily: (today: string) => Promise<void>): Jobs => ({ sendDaily }) as unknown as Jobs;

let logged: string[];
beforeEach(() => {
  logged = [];
  vi.spyOn(jobLog, 'error').mockImplementation((entry: unknown) => {
    logged.push(JSON.stringify(entry));
  });
});
afterEach(() => vi.restoreAllMocks());

describe('INV-221: the work of the day at the first GET /me', () => {
  test('К12: when the queue does not answer, the work of the day does not reject and the error is in the log without personal data', async () => {
    const failing = jobsThat(() => Promise.reject(new Error('connect ECONNREFUSED for maria@kantora-a.test, ЕГН 8001010008')));
    const daily = new DailyWork(failing, clockAt('2026-11-30T08:00:00Z'));
    const asked: string[] = [];
    daily.registerWorkspaceWork((workspaceId) => Promise.resolve(void asked.push(workspaceId)));

    expect(() => daily.start([WS_A])).not.toThrow();
    await expect(daily.run([WS_A])).resolves.toBeUndefined();

    expect(logged).toHaveLength(2); // К12: "грешката е в лога", once per call
    for (const line of logged) {
      expect(line).toContain('daily.failed');
      expect(line).toContain('ECONNREFUSED');
      expect(line).not.toContain('maria'); // К12: "без лични данни"
      expect(line).not.toContain('8001010008');
    }
    expect(asked).toEqual([]); // the next GET /me tries again
  });

  test('К12: a workspace whose work fails does not stop the work of the next one, and its error is in the log', async () => {
    const daily = new DailyWork(jobsThat(() => Promise.resolve()), clockAt('2026-11-30T08:00:00Z'));
    const done: string[] = [];
    daily.registerWorkspaceWork((workspaceId) => {
      if (workspaceId === WS_A) return Promise.reject(new Error('the queue does not answer'));
      done.push(workspaceId);
      return Promise.resolve();
    });

    await expect(daily.run([WS_A, WS_B])).resolves.toBeUndefined();

    expect(done).toEqual([WS_B]);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain(WS_A);
  });

  test('К6, К8: the work is for the day in Sofia time, for every workspace of the user', async () => {
    const days: string[] = [];
    const daily = new DailyWork(jobsThat((today) => Promise.resolve(void days.push(today))), clockAt('2026-11-30T23:30:00Z'));
    const asked: string[] = [];
    daily.registerWorkspaceWork((workspaceId, today) => Promise.resolve(void asked.push(`${workspaceId} ${today}`)));

    await daily.run([WS_A, WS_B]);

    expect(days).toEqual(['2026-12-01']);
    expect(asked).toEqual([`${WS_A} 2026-12-01`, `${WS_B} 2026-12-01`]);
  });

  test('К11: the job of a queue for a day has one id for every process, another for the next day and for another queue', () => {
    const id = dailyJobId('jobs.cleanup', '2026-11-30');
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(dailyJobId('jobs.cleanup', '2026-11-30')).toBe(id);
    expect(dailyJobId('jobs.cleanup', '2026-12-01')).not.toBe(id);
    expect(dailyJobId('audit.partitions', '2026-11-30')).not.toBe(id);
  });
});
