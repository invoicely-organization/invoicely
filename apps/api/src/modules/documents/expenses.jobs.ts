import { Injectable, type OnModuleInit } from '@nestjs/common';
import { expenseScanDataOf, Jobs } from '../../common/jobs/index.js';
import { ExpensesService } from './expenses.service.js';

// The handler of the queue of module documents (ADR-0004; it loads by the identifiers and calls the service):
// documents.scan, the scan of an uploaded expense. Its settings are in common/jobs.
@Injectable()
export class ExpensesJobs implements OnModuleInit {
  constructor(
    private readonly jobs: Jobs,
    private readonly expenses: ExpensesService,
  ) {}

  onModuleInit(): void {
    this.jobs.register('documents.scan', async (job) => {
      const data = expenseScanDataOf(job.data);
      if (data === null) throw new Error('documents.scan: the job has no valid companyId and documentId');
      await this.expenses.scan(data, job.lastAttempt);
    });
  }
}
