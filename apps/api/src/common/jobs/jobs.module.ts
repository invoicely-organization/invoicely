import { type DynamicModule, Module } from '@nestjs/common';
import { Clock } from '../clock/index.js';
import { Database } from '../db/index.js';
import { DailyWork } from './daily-work.js';
import { JobsCleanup } from './jobs-cleanup.js';
import { JobsController } from './jobs.controller.js';
import { Jobs, type JobsOptions } from './jobs.js';
import { TestJobsController } from './test-jobs.controller.js';

// Infrastructure: the background jobs (ADR-002 "3. Модули", common/jobs), for every module. Global, so a module's
// service sends a job and its `<module>.jobs.ts` registers a handler without importing this module. The status of a
// long operation (GET /companies/{companyId}/jobs/{jobId}) is its route; the route that sends a job by hand exists only
// in the test stack (`testStack`), as the test clock (INV-94 К11).
@Module({})
export class JobsModule {
  static forRoot(options: JobsOptions & { readonly testStack?: boolean }): DynamicModule {
    return {
      module: JobsModule,
      global: true,
      controllers: options.testStack === true ? [JobsController, TestJobsController] : [JobsController],
      providers: [
        { provide: Jobs, useFactory: (db: Database, clock: Clock) => new Jobs(options, db, clock), inject: [Database, Clock] },
        JobsCleanup,
        DailyWork,
      ],
      exports: [Jobs, DailyWork],
    };
  }
}
