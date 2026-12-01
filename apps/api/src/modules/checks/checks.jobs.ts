import { Injectable, type OnModuleInit } from '@nestjs/common';
import { checksRunDataOf, Jobs } from '../../common/jobs/index.js';
import { ChecksService } from './checks.service.js';

// The handlers of the queues of module checks (ADR-011; ADR-002 §3 "Jobs": load by the identifiers, call the service):
// checks.run and checks.dead-letter. Their settings are in common/jobs (the table of ADR-002 §6).
@Injectable()
export class ChecksJobs implements OnModuleInit {
  constructor(
    private readonly jobs: Jobs,
    private readonly checks: ChecksService,
  ) {}

  onModuleInit(): void {
    this.jobs.register('checks.run', async (job) => {
      const data = checksRunDataOf(job.data);
      if (data === null) throw new Error('checks.run: the job has no valid companyId and period');
      await this.checks.run(data);
    });
    this.jobs.register('checks.dead-letter', (job) => this.checks.jobFailed(job));
  }
}
