// INV-221 К12: GET /me answers with the same body when the work of the day fails, and does not wait for it. The work
// itself: common/jobs/daily-work.test.ts.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AuthUser } from '../../common/auth/index.js';
import type { Clock } from '../../common/clock/index.js';
import { DailyWork, jobLog, type Jobs } from '../../common/jobs/index.js';
import { WorkspacesController } from './workspaces.controller.js';
import type { Me, WorkspacesService } from './workspaces.service.js';

const WS_A = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4a01';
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

describe('INV-221: GET /me and the work of the day', () => {
  test('К12: when the queue does not answer, GET /me still answers with the same body and the error is in the log without personal data', async () => {
    const me: Me = { id: '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5e', email: 'maria@kantora-a.test', fullName: 'Мария Тестова', workspaces: [{ id: WS_A, name: 'Кантора А', role: 'workspace_owner' }] };
    const failing = jobsThat(() => Promise.reject(new Error('connect ECONNREFUSED for maria@kantora-a.test, ЕГН 8001010008')));
    const daily = new DailyWork(failing, clockAt('2026-11-30T08:00:00Z'));
    const run = vi.spyOn(daily, 'run');
    const controller = new WorkspacesController({ me: () => Promise.resolve(me) } as unknown as WorkspacesService, daily);

    await expect(controller.me({ id: me.id, email: me.email } as AuthUser)).resolves.toEqual(me); // К12: "пак връща 200"
    await run.mock.results[0]?.value; // the work of the day ends after the answer, and never rejects

    expect(logged).toHaveLength(1); // К12: "грешката е в лога"
    expect(logged[0]).toContain('daily.failed');
    expect(logged[0]).toContain('ECONNREFUSED');
    expect(logged[0]).not.toContain('maria'); // К12: "без лични данни"
    expect(logged[0]).not.toContain('8001010008');
    expect(logged[0]).not.toContain('Мария');
  });

  test('К12: GET /me does not wait for the work of the day', async () => {
    let release: () => void = () => undefined;
    const slow = jobsThat(() => new Promise<void>((resolve) => (release = resolve)));
    const daily = new DailyWork(slow, clockAt('2026-11-30T08:00:00Z'));
    const me: Me = { id: '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5e', email: 'maria@kantora-a.test', fullName: 'Мария Тестова', workspaces: [] };
    const controller = new WorkspacesController({ me: () => Promise.resolve(me) } as unknown as WorkspacesService, daily);

    await expect(controller.me({ id: me.id, email: me.email } as AuthUser)).resolves.toEqual(me); // the send still hangs
    release();
  });
});
