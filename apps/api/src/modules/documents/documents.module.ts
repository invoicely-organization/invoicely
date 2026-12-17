import { Module } from '@nestjs/common';
import { CounterpartiesModule } from '../counterparties/index.js';
import { FxModule } from '../fx/index.js';
import { WorkspacesModule } from '../workspaces/index.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsService } from './documents.service.js';
import { EXPENSE_SCANNER, OffScanner } from './expense-scanner.js';
import { ExpensesController } from './expenses.controller.js';
import { ExpensesJobs } from './expenses.jobs.js';
import { ExpensesService } from './expenses.service.js';
import { IssuedDocumentsService } from './issued-documents.service.js';

@Module({
  imports: [WorkspacesModule, CounterpartiesModule, FxModule],
  controllers: [DocumentsController, ExpensesController],
  // The scanner is the one of an api without a key for the AI: the real one, which asks Claude, takes its place here.
  providers: [DocumentsService, IssuedDocumentsService, ExpensesService, ExpensesJobs, { provide: EXPENSE_SCANNER, useClass: OffScanner }],
  exports: [DocumentsService, IssuedDocumentsService, ExpensesService],
})
export class DocumentsModule {}
