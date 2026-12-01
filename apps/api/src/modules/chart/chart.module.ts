import { Module } from '@nestjs/common';
import { WorkspacesModule } from '../workspaces/index.js';
import { ChartController } from './chart.controller.js';
import { ChartService } from './chart.service.js';

// The Nest module of chart, the chart of accounts (ADR-011).
@Module({
  imports: [WorkspacesModule],
  controllers: [ChartController],
  providers: [ChartService],
  exports: [ChartService],
})
export class ChartModule {}
