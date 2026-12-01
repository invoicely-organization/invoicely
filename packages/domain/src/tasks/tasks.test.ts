// INV-86 К8, К9 and К17, the pure part of ADR-010 "Задачи" and "Приоритет по законовия срок": the priority of a task,
// the order of the list, and which findings make a task.
//   - "висок: задача със законов срок (НАП, НОИ); в червено, когато срокът е до 3 дни или е минал;
//   - среден: задача без законов срок с блокираща или критична находка;
//   - нисък: другите задачи без законов срок."
//   - "Ред: по срок, най-ранният първо, задачите без срок накрая; после по приоритет; после по тежест."
//   - "Находка: по една задача за всяка отворена находка с тежест блокираща, критична или предупреждение. ...
//     Информацията не прави задача."
import { describe, expect, test } from 'vitest';
import { compareTasks, findingMakesTask, type OrderedTask, taskPriority } from './index.js';

describe('К8: the priority of a task', () => {
  test('К8: a task with a legal deadline is high', () => {
    expect(taskPriority({ kind: 'deadline', severity: null })).toBe('high');
  });

  test('К8: a finding task without a legal deadline is medium when blocking or critical, else low', () => {
    expect(taskPriority({ kind: 'finding', severity: 'blocking' })).toBe('medium');
    expect(taskPriority({ kind: 'finding', severity: 'critical' })).toBe('medium');
    expect(taskPriority({ kind: 'finding', severity: 'warning' })).toBe('low');
  });
});

describe('К9: which findings make a task', () => {
  test('К9: blocking, critical and warning make a task; info does not', () => {
    expect(findingMakesTask('blocking')).toBe(true);
    expect(findingMakesTask('critical')).toBe(true);
    expect(findingMakesTask('warning')).toBe(true);
    expect(findingMakesTask('info')).toBe(false);
  });
});

describe('К8, К17: the order of „Задачи“', () => {
  const t = (name: string, dueDate: string | null, priority: OrderedTask['priority'], severity: OrderedTask['severity'] = null, rank = 0) => ({
    name,
    dueDate,
    priority,
    severity,
    rank,
  });

  test('К8: by due date, the earliest first; the tasks without a due date last', () => {
    const tasks = [
      t('missing data', null, 'low', 'warning'),
      t('ДДС 10.2026', '2026-11-16', 'high'),
      t('ДДС 09.2026', '2026-10-14', 'high'),
      t('обр. 09.2026', '2026-10-26', 'high'),
    ];
    expect([...tasks].sort(compareTasks).map((x) => x.name)).toEqual(['ДДС 09.2026', 'обр. 09.2026', 'ДДС 10.2026', 'missing data']);
  });

  test('К8: then by priority, then by severity (ADR-010)', () => {
    const tasks = [
      t('warning', null, 'low', 'warning'),
      t('critical', null, 'medium', 'critical'),
      t('blocking', null, 'medium', 'blocking'),
    ];
    expect([...tasks].sort(compareTasks).map((x) => x.name)).toEqual(['blocking', 'critical', 'warning']);
  });

  test('К8: two deadlines on one day keep the order of the rules (ДДС before обр. 1 и обр. 6)', () => {
    const tasks = [t('обр.', '2027-02-25', 'high', null, 1), t('ДДС', '2027-02-25', 'high', null, 0)];
    expect([...tasks].sort(compareTasks).map((x) => x.name)).toEqual(['ДДС', 'обр.']);
  });
});
