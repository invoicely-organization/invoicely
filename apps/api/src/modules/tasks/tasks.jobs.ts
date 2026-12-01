import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Jobs, operationOf } from '../../common/jobs/index.js';
import { TasksService } from './tasks.service.js';

// The handlers of the queues of module tasks (ADR-011; ADR-002 §6): tasks.refresh (the deadlines, the tasks and the
// state of one company; its result is the result of its operation) and tasks.nightly. Their settings are in
// common/jobs/queues.ts.
@Injectable()
export class TasksJobs implements OnModuleInit {
  constructor(
    private readonly jobs: Jobs,
    private readonly tasks: TasksService,
  ) {}

  onModuleInit(): void {
    this.jobs.register('tasks.refresh', async (job) => {
      const op = operationOf(job.data);
      if (op === null) throw new Error('tasks.refresh: the job has no valid companyId and operationId');
      return this.tasks.refresh(op.companyId);
    });
    this.jobs.register('tasks.nightly', () => this.tasks.nightly());
  }
}
