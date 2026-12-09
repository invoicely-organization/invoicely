// INV-84 К14 (and К8, К11): the queues of this task with their explicit settings (task table "Опашките в тази задача";
// ADR-002 §6: "никоя не ползва стойностите по подразбиране на pg-boss"). No database.
//
// Contract assumed (the task gives the behaviour, not these names; the test author decided them, see the PR):
// - apps/api/src/common/jobs/queues.ts exports QUEUES: a record by queue name of the options common/jobs gives to
//   pg-boss's createQueue (pg-boss names: policy, retryLimit, retryDelay, retryBackoff, expireInSeconds, deadLetter).
// - "Опити" of the task is the number of attempts. pg-boss's retryLimit counts the retries after the first attempt
//   (https://github.com/timgit/pg-boss/blob/master/docs/api/queues.md, read 01.12.2026: "retryLimit ... number of
//   retries", default 2), so retryLimit = attempts − 1. К11 confirms it: checks.run goes to checks.dead-letter after it
//   fails "и на третия опит", so it has 3 attempts in all. "Пауза" is retryDelay in seconds, "нарастваща" is
//   retryBackoff: true, "Лимит на опит" is expireInSeconds.
// - The pg-boss defaults of that page: retryLimit 2, retryDelay 0, retryBackoff false, expireInSeconds 900 (15 min).
import { describe, expect, test } from 'vitest';
import { QUEUES, SCHEDULES, SCHEDULE_TIME_ZONE } from './queues.ts';

const PG_BOSS_DEFAULTS = { retryLimit: 2, retryDelay: 0, retryBackoff: false, expireInSeconds: 900 };

describe('К14: the four queues of INV-84 with the settings of the task table', () => {
  test('К14: checks.run: 3 attempts, 10 s growing pause, 2 min per attempt, to checks.dead-letter, stately', () => {
    expect(QUEUES['checks.run']).toMatchObject({
      retryLimit: 2, // table: Опити 3 (К11: dead letter after the third attempt)
      retryDelay: 10, // table: Пауза 10 s
      retryBackoff: true, // table: нарастваща
      expireInSeconds: 120, // table: Лимит на опит 2 min
      deadLetter: 'checks.dead-letter', // ADR-002 §6 правило 3; К11
      policy: 'stately', // ADR-002 §6 правило 5: "политика stately"; К8
    });
  });

  test('К14: checks.dead-letter: 5 attempts, 1 min pause, 1 min per attempt', () => {
    expect(QUEUES['checks.dead-letter']).toMatchObject({
      retryLimit: 4, // table: Опити 5
      retryDelay: 60, // table: Пауза 1 min
      retryBackoff: false, // table: no "нарастваща"
      expireInSeconds: 60, // table: Лимит на опит 1 min
    });
  });

  test('К14: audit.partitions: 3 attempts, 1 h pause, 5 min per attempt', () => {
    expect(QUEUES['audit.partitions']).toMatchObject({
      retryLimit: 2, // table: Опити 3
      retryDelay: 3600, // table: Пауза 1 h
      retryBackoff: false,
      expireInSeconds: 300, // table: Лимит на опит 5 min
    });
  });

  test('К14: jobs.cleanup: 2 attempts, 10 min pause, 5 min per attempt', () => {
    expect(QUEUES['jobs.cleanup']).toMatchObject({
      retryLimit: 1, // table: Опити 2
      retryDelay: 600, // table: Пауза 10 min
      retryBackoff: false,
      expireInSeconds: 300, // table: Лимит на опит 5 min
    });
  });

  test('К14: every queue sets all four values itself, and none has all of them at the pg-boss defaults', () => {
    for (const name of ['checks.run', 'checks.dead-letter', 'audit.partitions', 'jobs.cleanup'] as const) {
      const q: Record<string, unknown> = QUEUES[name];
      for (const key of Object.keys(PG_BOSS_DEFAULTS)) expect(q[key], `${name}.${key} is set explicitly`).toBeDefined(); // ADR-002 §6
      const allDefault = Object.entries(PG_BOSS_DEFAULTS).every(([k, v]) => q[k] === v);
      expect(allDefault, `${name} is not the pg-boss defaults`).toBe(false); // К14
    }
  });

  test('the queue names start with the name of their owner (ADR-011 "Тест на опашките")', () => {
    // Owners: checks.* -> checks, audit.* -> audit, jobs.cleanup -> common/jobs (ADR-011 tables).
    expect(Object.keys(QUEUES).sort()).toEqual(expect.arrayContaining(['audit.partitions', 'checks.dead-letter', 'checks.run', 'jobs.cleanup']));
    for (const name of Object.keys(QUEUES)) expect(name).toMatch(/^(checks|audit|jobs|tasks|documents|invoicing|posting|bank|vat|onboarding|fx|mail)\./);
  });
});

// INV-86 (ADR-002 §6, the table): "tasks.nightly | tasks | в 02:00 софийско време пуска по една tasks.refresh на фирма ... |
// 2 | 5 min | 5 min" and "tasks.refresh | tasks | срокове, задачи и състоянието на фирмата ... | 3 | 30 s | 2 min".
describe('INV-86 К15: the queues of module tasks with the settings of ADR-002 §6', () => {
  test('К15: tasks.refresh: 3 attempts, 30 s pause, 2 min per attempt, to checks.dead-letter, one per company (stately)', () => {
    expect(QUEUES['tasks.refresh']).toMatchObject({
      retryLimit: 2, // Опити 3
      retryDelay: 30, // Пауза 30 s
      retryBackoff: false,
      expireInSeconds: 120, // Лимит на опит 2 min
      deadLetter: 'checks.dead-letter', // ADR-002 §6 правило 3
      policy: 'stately', // К12: one refresh of a company at a time (key {companyId}:company)
    });
  });

  test('К15: tasks.nightly: 2 attempts, 5 min pause, 5 min per attempt, every night at 02:00 Sofia time', () => {
    expect(QUEUES['tasks.nightly']).toMatchObject({
      retryLimit: 1, // Опити 2
      retryDelay: 300, // Пауза 5 min
      retryBackoff: false,
      expireInSeconds: 300, // Лимит на опит 5 min
      deadLetter: 'checks.dead-letter',
    });
    expect(SCHEDULES).toContainEqual({ queue: 'tasks.nightly', cron: '0 2 * * *' });
    expect(SCHEDULE_TIME_ZONE).toBe('Europe/Sofia');
  });
});

// INV-219 (ADR-002 §6, the table): "invoicing.pdf | invoicing | PDF на издаден документ | 3 | 30 s, нарастваща | 2 min".
describe('INV-219 К6: the queue of the PDF of an issued document with the settings of ADR-002 §6', () => {
  test('К6: invoicing.pdf: 3 attempts, 30 s growing pause, 2 min per attempt, to checks.dead-letter', () => {
    expect(QUEUES['invoicing.pdf']).toMatchObject({
      retryLimit: 2, // Опити 3
      retryDelay: 30, // Пауза 30 s
      retryBackoff: true, // нарастваща
      expireInSeconds: 120, // Лимит на опит 2 min
      deadLetter: 'checks.dead-letter', // ADR-002 §6 правило 3
    });
  });
});
