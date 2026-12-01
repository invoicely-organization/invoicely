// INV-86 К6, К9 and К15, the pure part of ADR-010 "Задачи": one open task per cause (a legal deadline or a finding); a
// task whose cause is gone is closed with the reason "причината изчезна"; a second refresh with the same causes changes
// nothing (no duplicates).
import { describe, expect, test } from 'vitest';
import { CLOSED_REASON_CAUSE_GONE, planTasks } from './task-sync.js';

describe('К9, К15: one open task per cause', () => {
  test('К15: a cause without an open task gets one; the same causes again change nothing', () => {
    const first = planTasks([], ['d1', 'd2']);
    expect(first).toEqual({ create: ['d1', 'd2'], close: [] });
    const second = planTasks(
      [
        { id: 't1', causeId: 'd1' },
        { id: 't2', causeId: 'd2' },
      ],
      ['d1', 'd2'],
    );
    expect(second).toEqual({ create: [], close: [] }); // К15 "не дублира срокове и задачи"
  });

  test('К6, К9: a task whose cause is gone is closed; a returned cause gets a new task', () => {
    expect(planTasks([{ id: 't1', causeId: 'f1' }], [])).toEqual({ create: [], close: ['t1'] }); // К9
    expect(planTasks([], ['f1'])).toEqual({ create: ['f1'], close: [] }); // К6 "когато го включа, се връщат"
  });

  test('К9: the reason of the closing is "причината изчезна" (cause_gone)', () => {
    expect(CLOSED_REASON_CAUSE_GONE).toBe('cause_gone');
  });
});
