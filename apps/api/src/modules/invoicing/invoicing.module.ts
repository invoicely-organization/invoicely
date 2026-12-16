import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/index.js';
import { FxModule } from '../fx/index.js';
import { WorkspacesModule } from '../workspaces/index.js';
import { InvoicingJobs } from './invoicing.jobs.js';
import { SalesDocumentsController } from './sales-documents.controller.js';
import { SalesDocumentsService } from './sales-documents.service.js';

@Module({
  imports: [WorkspacesModule, DocumentsModule, FxModule],
  controllers: [SalesDocumentsController],
  providers: [SalesDocumentsService, InvoicingJobs],
})
export class InvoicingModule {}
