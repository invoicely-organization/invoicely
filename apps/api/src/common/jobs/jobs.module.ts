import { type DynamicModule, Module } from '@nestjs/common';
import { JobsCleanup } from './jobs-cleanup.js';
import { Jobs, type JobsOptions } from './jobs.js';

// Infrastructure: the background jobs (ADR-002 "3. Модули", common/jobs), for every module. Global, so a module's
// service sends a job and its `<module>.jobs.ts` registers a handler without importing this module.
@Module({})
export class JobsModule {
  static forRoot(options: JobsOptions): DynamicModule {
    return {
      module: JobsModule,
      global: true,
      providers: [{ provide: Jobs, useFactory: () => new Jobs(options) }, JobsCleanup],
      exports: [Jobs],
    };
  }
}
