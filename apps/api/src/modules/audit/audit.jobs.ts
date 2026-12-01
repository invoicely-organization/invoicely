import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Database } from '../../common/db/index.js';
import { jobLog, Jobs } from '../../common/jobs/index.js';
import { createPartitions } from './audit.repository.js';

// ADR-003 §19: "Фонова задача създава частите 3 месеца напред".
const MONTHS_AHEAD = 3;

// The handler of audit.partitions, the queue of module audit (ADR-011; ADR-002 §6): every month, and at every start of
// the jobs, it creates the parts of the audit log that are missing. Running it twice creates nothing more.
@Injectable()
export class AuditJobs implements OnModuleInit {
  constructor(
    private readonly jobs: Jobs,
    private readonly db: Database,
  ) {}

  onModuleInit(): void {
    this.jobs.register('audit.partitions', async () => {
      const created = await this.db.withSystemTx((tx) => createPartitions(tx, MONTHS_AHEAD));
      jobLog.log({ event: 'audit.partitions', created });
    });
  }
}
