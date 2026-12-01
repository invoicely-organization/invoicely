import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Clock } from '../clock/index.js';
import { Database } from '../db/index.js';
import { deleteExpiredKeys } from '../idempotency/index.js';
import { jobLog } from './job-log.js';
import { Jobs } from './jobs.js';

// The handler of jobs.cleanup, the queue of common/jobs itself (ADR-002 §6; ADR-011 infrastructure): every night it
// deletes the idempotency keys older than 7 days. Running it twice deletes nothing more.
@Injectable()
export class JobsCleanup implements OnModuleInit {
  constructor(
    private readonly jobs: Jobs,
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.jobs.register('jobs.cleanup', async () => {
      const deleted = await this.db.withSystemTx((tx) => deleteExpiredKeys(tx, this.clock.now()));
      jobLog.log({ event: 'jobs.cleanup', deletedIdempotencyKeys: deleted });
    });
  }
}
