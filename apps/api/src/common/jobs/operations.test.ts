// INV-86 К13: the refresh "падне и на последния опит": the operation (ADR-003 §19 `operations`, the jobId of the api) is
// failed only after the last attempt of its queue; before it, the job is tried again and the operation waits. pg-boss
// counts the retries after the first attempt (retryCount 0 on the first attempt; retryLimit = attempts − 1).
import { describe, expect, test } from 'vitest';
import { isLastAttempt } from './operations.js';
import { QUEUES } from './queues.js';

describe('К13: the last attempt of tasks.refresh', () => {
  test('К13: tasks.refresh has 3 attempts: the 1st and 2nd are not the last, the 3rd is', () => {
    const { retryLimit } = QUEUES['tasks.refresh'];
    expect(isLastAttempt(0, retryLimit)).toBe(false);
    expect(isLastAttempt(1, retryLimit)).toBe(false);
    expect(isLastAttempt(2, retryLimit)).toBe(true);
  });
});
