import { Module, type OnModuleInit } from '@nestjs/common';
import { ChartModule, ChartService } from '../chart/index.js';
import { PeriodsModule } from '../periods/index.js';
import { WorkspacesModule } from '../workspaces/index.js';
import { BankAccountsController } from './bank-accounts.controller.js';
import { BankAccountsService } from './bank-accounts.service.js';
import { CompaniesController } from './companies.controller.js';
import { vatRegistration } from './companies.queries.js';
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
export class CompaniesModule implements OnModuleInit {
  constructor(private readonly chart: ChartService) {}

  // chart reads the VAT registration of a company through companies, its owner (ADR-011): chart is used by companies
  // and may not import it, so the reader is given here (INV-119).
  onModuleInit(): void {
    this.chart.useCompanyVatRegistration(vatRegistration);
  }
}
