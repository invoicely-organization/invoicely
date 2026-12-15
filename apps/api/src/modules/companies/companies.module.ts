import { Module } from '@nestjs/common';
import { WorkspacesModule } from '../workspaces/index.js';
import { BankAccountsController } from './bank-accounts.controller.js';
import { BankAccountsService } from './bank-accounts.service.js';
import { CompaniesController } from './companies.controller.js';
import { CompanyRecords } from './companies.records.js';
import { CompaniesService } from './companies.service.js';

@Module({
  imports: [WorkspacesModule],
  controllers: [CompaniesController, BankAccountsController],
  providers: [CompaniesService, CompanyRecords, BankAccountsService],
  exports: [CompaniesService],
})
export class CompaniesModule {}
