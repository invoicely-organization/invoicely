import { Module } from '@nestjs/common';
import { CounterpartiesModule } from '../counterparties/index.js';
import { FxModule } from '../fx/index.js';
import { WorkspacesModule } from '../workspaces/index.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsService } from './documents.service.js';
import { SCAN_CONFIG, type ScanConfig } from '../../common/config/index.js';
import { ClaudeScanner } from './claude-scanner.js';
import { EXPENSE_SCANNER, type ExpenseScanner, OffScanner } from './expense-scanner.js';
import { ExpensesController } from './expenses.controller.js';
import { ExpensesJobs } from './expenses.jobs.js';
import { ExpensesService } from './expenses.service.js';
import { IssuedDocumentsService } from './issued-documents.service.js';
import { SamplesScanner } from './samples-scanner.js';

// Who scans an uploaded expense, by the settings of the api: Claude with a key, nobody without one, and for local work
// the scanner that answers for the sample files.
function scannerOf(scan: ScanConfig): ExpenseScanner {
  if (scan.scanner === 'claude') return new ClaudeScanner({ apiKey: scan.apiKey, model: scan.model });
  return scan.scanner === 'samples' ? new SamplesScanner() : new OffScanner();
}

@Module({
  imports: [WorkspacesModule, CounterpartiesModule, FxModule],
  controllers: [DocumentsController, ExpensesController],
  providers: [DocumentsService, IssuedDocumentsService, ExpensesService, ExpensesJobs, { provide: EXPENSE_SCANNER, useFactory: scannerOf, inject: [SCAN_CONFIG] }],
  exports: [DocumentsService, IssuedDocumentsService, ExpensesService],
})
export class DocumentsModule {}
