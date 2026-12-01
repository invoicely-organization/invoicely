import { Module } from '@nestjs/common';
import { TasksModule } from '../tasks/index.js';
import { WorkspacesModule } from '../workspaces/index.js';
import { ChecksController } from './checks.controller.js';
import { ChecksJobs } from './checks.jobs.js';
import { ChecksService } from './checks.service.js';

@Module({
  imports: [WorkspacesModule, TasksModule],
  controllers: [ChecksController],
  providers: [ChecksService, ChecksJobs],
  exports: [ChecksService],
})
export class ChecksModule {}
