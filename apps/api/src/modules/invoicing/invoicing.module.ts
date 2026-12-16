import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/index.js';
import { WorkspacesModule } from '../workspaces/index.js';
import { InvoicingJobs } from './invoicing.jobs.js';
import { IssuedInvoicesController } from './issued-invoices.controller.js';
import { IssuedInvoicesService } from './issued-invoices.service.js';
import { SalesDocumentsController } from './sales-documents.controller.js';
import { SalesDocumentsService } from './sales-documents.service.js';

@Module({
  imports: [WorkspacesModule, DocumentsModule],
  controllers: [SalesDocumentsController, IssuedInvoicesController],
  providers: [IssuedInvoicesService, SalesDocumentsService, InvoicingJobs],
})
export class InvoicingModule {}
