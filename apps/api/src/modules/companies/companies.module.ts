import { Module } from '@nestjs/common';
import { ChartModule } from '../chart/index.js';
import { PeriodsModule } from '../periods/index.js';
import { WorkspacesModule } from '../workspaces/index.js';
import { BankAccountsController } from './bank-accounts.controller.js';
import { BankAccountsService } from './bank-accounts.service.js';
import { CompaniesController } from './companies.controller.js';
import { CompanyRecords } from './companies.records.js';
import { CompaniesService } from './companies.service.js';
import { CompanyTransfersController } from './company-transfers.controller.js';
import { CompanyTransfersService } from './company-transfers.service.js';

@Module({
  imports: [WorkspacesModule, ChartModule, PeriodsModule],
  controllers: [CompaniesController, BankAccountsController, CompanyTransfersController],
  providers: [CompaniesService, CompanyRecords, BankAccountsService, CompanyTransfersService],
  exports: [CompaniesService],
})
export class CompaniesModule {}
