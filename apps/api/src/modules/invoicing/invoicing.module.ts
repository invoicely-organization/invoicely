import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/index.js';
import { WorkspacesModule } from '../workspaces/index.js';
import { InvoicingController } from './invoicing.controller.js';
import { InvoicingJobs } from './invoicing.jobs.js';
import { InvoicingService } from './invoicing.service.js';
import { IssuedInvoicesController } from './issued-invoices.controller.js';
import { IssuedInvoicesService } from './issued-invoices.service.js';

@Module({
  imports: [WorkspacesModule, DocumentsModule],
  controllers: [InvoicingController, IssuedInvoicesController],
  providers: [InvoicingService, IssuedInvoicesService, InvoicingJobs],
  exports: [InvoicingService],
})
export class InvoicingModule {}
