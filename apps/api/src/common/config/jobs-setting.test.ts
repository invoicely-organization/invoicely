// INV-84 К14: "Една настройка в конфигурацията казва дали api взима фонови задачи" (task "Какво правим" т. 1; ADR-002
// §6; ADR-013 "Решение на Йоан от 30.11.2026"). Splitting off a worker later is a change of this setting, not of code.
//
// Contract assumed (the task gives the behaviour, not the name; the test author decided it, see the PR):
// - the environment variable JOBS_ENABLED, "true" or "false", read by readConfig into `jobsEnabled: boolean`;
//   another value stops the start with ConfigError naming the variable (ADR-002 §11: config checked with zod).
//   Without the variable the jobs are on: until the worker is split off (after M1) the api is the only process that
//   can take them, so a deploy without the variable still runs the checks.
// - render.yaml sets JOBS_ENABLED=true on the api (staging step 5: "фоновите задачи са тръгнали"; the check of the file
//   is e2e/jobs-render.test.mjs); the E2E stack (tools/e2e/stack.mjs) sets it too.
import { describe, expect, test } from 'vitest';
import { ConfigError, readConfig } from './config.ts';

const BASE = {
  MIGRATIONS_DATABASE_URL: 'postgresql://app_owner@127.0.0.1:5432/postgres',
  DATABASE_URL: 'postgresql://app_api@127.0.0.1:5432/postgres',
};

describe('К14: the setting that turns the background jobs on in the api', () => {
  test('К14: JOBS_ENABLED=true turns them on', () => {
    expect(readConfig({ ...BASE, JOBS_ENABLED: 'true' })).toMatchObject({ jobsEnabled: true }); // К14 "с включена настройка"
  });

  test('К14: JOBS_ENABLED=false turns them off', () => {
    expect(readConfig({ ...BASE, JOBS_ENABLED: 'false' })).toMatchObject({ jobsEnabled: false }); // К14 "с изключена настройка"
  });

  test('К14: without the variable the jobs are on, so a deploy needs no manual step', () => {
    expect(readConfig({ ...BASE })).toMatchObject({ jobsEnabled: true });
    expect(readConfig({ ...BASE, JOBS_ENABLED: '' })).toMatchObject({ jobsEnabled: true });
  });

  test('К14: another value stops the start and names the variable', () => {
    expect(() => readConfig({ ...BASE, JOBS_ENABLED: 'yes' })).toThrow(ConfigError); // ADR-002 §11
    expect(() => readConfig({ ...BASE, JOBS_ENABLED: 'yes' })).toThrow(/JOBS_ENABLED/);
  });
});
