import { Module } from '@nestjs/common';
import { ChartModule } from '../chart/index.js';
import { PeriodsModule } from '../periods/index.js';
import { WorkspacesModule } from '../workspaces/index.js';
import { CompaniesController } from './companies.controller.js';
import { CompanyRecords } from './companies.records.js';
import { CompaniesService } from './companies.service.js';

@Module({
  imports: [WorkspacesModule, ChartModule, PeriodsModule],
  controllers: [CompaniesController],
  providers: [CompaniesService, CompanyRecords],
  exports: [CompaniesService],
})
export class CompaniesModule {}
