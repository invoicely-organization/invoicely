import { Module } from '@nestjs/common';
import { WorkspacesModule } from '../workspaces/index.js';
import { PeriodsController } from './periods.controller.js';
import { PeriodsService } from './periods.service.js';

// The Nest module of periods (ADR-011).
@Module({
  imports: [WorkspacesModule],
  controllers: [PeriodsController],
  providers: [PeriodsService],
  exports: [PeriodsService],
})
export class PeriodsModule {}
