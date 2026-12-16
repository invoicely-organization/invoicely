import { Injectable, type OnModuleInit } from '@nestjs/common';
import { jobLog, Jobs } from '../../common/jobs/index.js';
import { FxService } from './fx.service.js';

// The handler of fx.rates, the queue of module fx: it loads the rates the ECB has published since the last day the
// table has. Sent on working days after the ECB publishes (the schedule of common/jobs) and at the first login of a
// day (DailyWork), for an api that sleeps. Running it twice adds nothing.
@Injectable()
export class FxJobs implements OnModuleInit {
  constructor(
    private readonly jobs: Jobs,
    private readonly fx: FxService,
  ) {}

  onModuleInit(): void {
    this.jobs.register('fx.rates', async () => {
      const loaded = await this.fx.load();
      jobLog.log({ event: 'fx.rates', loaded });
    });
  }
}
