import { Module } from '@nestjs/common';
import { FxJobs } from './fx.jobs.js';
import { FxService } from './fx.service.js';

@Module({ providers: [FxService, FxJobs], exports: [FxService] })
export class FxModule {}
