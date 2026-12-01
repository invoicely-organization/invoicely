import { Module } from '@nestjs/common';
import { WorkspacesModule } from '../workspaces/index.js';
import { CounterpartiesController } from './counterparties.controller.js';
import { CounterpartiesService } from './counterparties.service.js';

@Module({
  imports: [WorkspacesModule],
  controllers: [CounterpartiesController],
  providers: [CounterpartiesService],
  exports: [CounterpartiesService],
})
export class CounterpartiesModule {}
