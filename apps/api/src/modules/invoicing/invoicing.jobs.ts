import { Injectable, type OnModuleInit } from '@nestjs/common';
import { documentPdfDataOf, Jobs } from '../../common/jobs/index.js';
import { SalesDocumentsService } from './sales-documents.service.js';

// The handler of the queue of module invoicing (ADR-0004; it loads by the identifiers and calls
// the service): invoicing.pdf, the archive copy of the PDF of an issued document. Its settings are in common/jobs.
@Injectable()
export class InvoicingJobs implements OnModuleInit {
  constructor(
    private readonly jobs: Jobs,
    private readonly documents: SalesDocumentsService,
  ) {}

  onModuleInit(): void {
    this.jobs.register('invoicing.pdf', async (job) => {
      const data = documentPdfDataOf(job.data);
      if (data === null) throw new Error('invoicing.pdf: the job has no valid companyId and documentId');
      await this.documents.makePdf(data);
    });
  }
}
