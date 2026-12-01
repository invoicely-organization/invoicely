import { Module } from '@nestjs/common';
import { PeriodsModule } from '../periods/index.js';
import { WorkspacesModule } from '../workspaces/index.js';
import { TasksController } from './tasks.controller.js';
import { TasksJobs } from './tasks.jobs.js';
import { TasksService } from './tasks.service.js';

@Module({
  imports: [WorkspacesModule, PeriodsModule],
  controllers: [TasksController],
  providers: [TasksService, TasksJobs],
  exports: [TasksService],
})
export class TasksModule {}
