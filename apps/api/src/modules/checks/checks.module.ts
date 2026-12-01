import { Module } from '@nestjs/common';
import { WorkspacesModule } from '../workspaces/index.js';
import { ChecksController } from './checks.controller.js';
import { ChecksJobs } from './checks.jobs.js';
import { ChecksService } from './checks.service.js';

@Module({
  imports: [WorkspacesModule],
  controllers: [ChecksController],
  providers: [ChecksService, ChecksJobs],
  exports: [ChecksService],
})
export class ChecksModule {}
