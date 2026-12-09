import { Injectable, type OnModuleInit } from '@nestjs/common';
import { documentPdfDataOf, Jobs } from '../../common/jobs/index.js';
import { IssuedInvoicesService } from './issued-invoices.service.js';

// The handler of the queue of module invoicing (ADR-011; ADR-002 §3 "Jobs": load by the identifiers, call the
// service): invoicing.pdf, the archive copy of the PDF of an issued document (INV-228). Its settings are in common/jobs
// (the table of ADR-002 §6).
@Injectable()
export class InvoicingJobs implements OnModuleInit {
  constructor(
    private readonly jobs: Jobs,
    private readonly invoices: IssuedInvoicesService,
  ) {}

  onModuleInit(): void {
    this.jobs.register('invoicing.pdf', async (job) => {
      const data = documentPdfDataOf(job.data);
      if (data === null) throw new Error('invoicing.pdf: the job has no valid companyId and documentId');
      await this.invoices.makePdf(data);
    });
  }
}
