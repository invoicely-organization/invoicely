import { Module } from '@nestjs/common';
import { ChartModule } from '../chart/index.js';
import { PeriodsModule } from '../periods/index.js';
import { WorkspacesModule } from '../workspaces/index.js';
import { CompaniesController } from './companies.controller.js';
import { CompanyRecords } from './companies.records.js';
import { CompaniesService } from './companies.service.js';
import { CompanyTransfersController } from './company-transfers.controller.js';
import { CompanyTransfersService } from './company-transfers.service.js';

@Module({
  imports: [WorkspacesModule, ChartModule, PeriodsModule],
  controllers: [CompaniesController, CompanyTransfersController],
  providers: [CompaniesService, CompanyRecords, CompanyTransfersService],
  exports: [CompaniesService],
})
export class CompaniesModule {}
