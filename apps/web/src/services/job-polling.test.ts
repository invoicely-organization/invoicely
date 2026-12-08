// ADR-001 §11: the polling of a long operation (INV-86 К12: the button of „Провери сега“ waits on it).
import { describe, expect, test } from 'vitest';
import { jobPollInterval } from './job-polling';

describe('jobPollInterval (ADR-001 §11)', () => {
  test('every 1 s the first 10 s, every 3 s up to 2 minutes, then every 10 s', () => {
    expect(jobPollInterval('queued', 0)).toBe(1_000);
    expect(jobPollInterval('running', 9)).toBe(1_000);
    expect(jobPollInterval('running', 10)).toBe(3_000);
    expect(jobPollInterval('running', 46)).toBe(3_000);
    expect(jobPollInterval('running', 47)).toBe(10_000);
    expect(jobPollInterval(undefined, 0)).toBe(1_000);
  });

  test('no more reads once the job is succeeded or failed', () => {
    expect(jobPollInterval('succeeded', 3)).toBe(false);
    expect(jobPollInterval('failed', 60)).toBe(false);
  });
});
