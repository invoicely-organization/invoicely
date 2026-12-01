import { Injectable, type OnModuleInit } from '@nestjs/common';
import { uuidSchema } from '@invoicely/shared';
import { z } from 'zod';
import { Jobs, operationOf } from '../../common/jobs/index.js';
import { TasksService } from './tasks.service.js';

// The handlers of the queues of module tasks (ADR-011; ADR-002 §6): tasks.refresh (the deadlines, the tasks and the
// state of one company; its result is the result of its operation) and tasks.nightly. Their settings are in
// common/jobs/queues.ts.
// The companies of a night: null (every company) from the schedule; the ids the route of the test stack gives.
const nightlySchema = z.object({ companyIds: z.array(uuidSchema) });
function nightlyScopeOf(data: unknown): readonly string[] | null {
  const parsed = nightlySchema.safeParse(data);
  return parsed.success ? parsed.data.companyIds : null;
}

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
    this.jobs.register('tasks.nightly', (job) => this.tasks.nightly(nightlyScopeOf(job.data)));
  }
}
