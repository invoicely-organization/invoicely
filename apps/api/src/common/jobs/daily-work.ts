import { sofiaDate } from '@invoicely/domain/calendar';
import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '../clock/index.js';
import { jobLog, safeErrorText } from './job-log.js';
import { Jobs } from './jobs.js';

// The daily work of one workspace, given by the module that owns it (common never imports a module): `today` is the day
// in Sofia time. It decides itself whether the day's work of the workspace is already done.
export type WorkspaceDailyWork = (workspaceId: string, today: string) => Promise<void>;

// The work of the day starts at the first login of the day, not by the clock and not at the start of the api (INV-221
// т. 3, т. 4; ADR-002 §6): the api sleeps without requests (the free plan, ADR-013), so a run by the clock is missed,
// and a run at every start works while the user opens his first screens. GET /me calls `start` and does not wait for
// it. For the whole server: one jobs.cleanup and one audit.partitions a day (Jobs.sendDaily). For each workspace of
// the user: what its modules registered (module tasks: the refresh of its companies not refreshed today).
@Injectable()
export class DailyWork {
  private readonly ofWorkspace: WorkspaceDailyWork[] = [];

  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // Given by the owner of the work (ADR-011) in its onModuleInit.
  registerWorkspaceWork(work: WorkspaceDailyWork): void {
    this.ofWorkspace.push(work);
  }

  // Starts the work of the day and returns at once: the answer of GET /me never waits for it and never fails with it.
  start(workspaceIds: readonly string[]): void {
    void this.run(workspaceIds);
  }

  // Never rejects: a failure (the queue does not answer) goes to the log, without personal data (jobLog), and the next
  // GET /me tries again.
  async run(workspaceIds: readonly string[]): Promise<void> {
    let today: string;
    try {
      today = sofiaDate(this.clock.now());
      await this.jobs.sendDaily(today);
    } catch (error) {
      jobLog.error({ event: 'daily.failed', scope: 'server', error: safeErrorText(error) });
      return;
    }
    for (const workspaceId of workspaceIds) {
      for (const work of this.ofWorkspace) {
        try {
          await work(workspaceId, today);
        } catch (error) {
          jobLog.error({ event: 'daily.failed', scope: 'workspace', workspaceId, error: safeErrorText(error) });
        }
      }
    }
  }
}
