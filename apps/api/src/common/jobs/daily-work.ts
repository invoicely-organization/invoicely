import { Inject, Injectable } from '@nestjs/common';
import { Clock, sofiaDate } from '../clock/index.js';
import { jobLog, safeErrorText } from './job-log.js';
import { Jobs } from './jobs.js';

// The work of the day starts at the first login of the day, not by the clock and not at the start of the api (INV-221
// т. 3, т. 4; ADR-002 §6): the api sleeps without requests (the free plan, ADR-013), so a run by the clock is missed,
// and a run at every start works while the user opens his first screens. GET /me calls `start` and does not wait for
// it: one jobs.cleanup and one audit.partitions a day for the whole server (Jobs.sendDaily).
@Injectable()
export class DailyWork {
  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // Starts the work of the day and returns at once: the answer of GET /me never waits for it and never fails with it.
  start(): void {
    void this.run();
  }

  // Never rejects: a failure (the queue does not answer) goes to the log, without personal data (jobLog), and the next
  // GET /me tries again.
  async run(): Promise<void> {
    try {
      await this.jobs.sendDaily(sofiaDate(this.clock.now()));
    } catch (error) {
      jobLog.error({ event: 'daily.failed', scope: 'server', error: safeErrorText(error) });
    }
  }
}
