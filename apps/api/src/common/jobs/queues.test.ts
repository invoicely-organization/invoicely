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
import { QUEUES, WORKERS } from './queues.ts';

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

  test('ADR-002 §6: every queue says how it is taken (no pg-boss default of one job per poll every 2 s); checks.run takes several jobs at once, so the check of one company does not wait behind the checks of all the others (INV-84 К1 "до минута")', () => {
    expect(Object.keys(WORKERS).sort()).toEqual(Object.keys(QUEUES).sort());
    for (const [name, w] of Object.entries(WORKERS)) {
      expect(w.localConcurrency, `${name}.localConcurrency`).toBeGreaterThanOrEqual(1);
      expect(w.pollingIntervalSeconds, `${name}.pollingIntervalSeconds`).toBeGreaterThanOrEqual(0.5); // the pg-boss minimum
    }
    const run = WORKERS['checks.run'];
    expect(run.localConcurrency / run.pollingIntervalSeconds).toBeGreaterThan(1 / 2); // more than the default 0.5 jobs/s
    // The jobs of the clock and the dead letters stay one at a time: two runs of the same schedule never overlap.
    for (const name of ['checks.dead-letter', 'audit.partitions', 'jobs.cleanup'] as const) expect(WORKERS[name].localConcurrency).toBe(1);
  });

  test('the queue names start with the name of their owner (ADR-011 "Тест на опашките")', () => {
    // Owners: checks.* -> checks, audit.* -> audit, jobs.cleanup -> common/jobs (ADR-011 tables).
    expect(Object.keys(QUEUES).sort()).toEqual(expect.arrayContaining(['audit.partitions', 'checks.dead-letter', 'checks.run', 'jobs.cleanup']));
    for (const name of Object.keys(QUEUES)) expect(name).toMatch(/^(checks|audit|jobs|tasks|documents|invoicing|posting|bank|vat|onboarding|fx|mail)\./);
  });
});
