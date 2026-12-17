import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type ScanNote, SCAN_FAILED_NOTE, expenseProblems, problemCounts, scanCutNote } from '@invoicely/domain/expense';
import {
  EXPENSE_FILE_MAX_BYTES,
  FILE_EMPTY_MESSAGE,
  FILE_NOT_UPLOADED_MESSAGE,
  FILE_TOO_LARGE_MESSAGE,
  type PendingExpense,
  type PendingExpenses,
  UNSUPPORTED_FILE_TYPE_MESSAGE,
  type UploadedExpense,
  expenseFileTypeOf,
} from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock, sofiaDate } from '../../common/clock/index.js';
import { Database, uuidV7 } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { withIdempotency } from '../../common/idempotency/index.js';
import { type ExpenseScanData, Jobs, jobLog, safeErrorText } from '../../common/jobs/index.js';
import { companiesQueries } from '../companies/index.js';
import { FilesService, filesQueries } from '../files/index.js';
import { EXPENSE_SCANNER, type ExpenseScanner, SCAN_MAX_PAGES, type ScanPage, type ScanResult, scanResultSchema } from './expense-scanner.js';
import * as repository from './expenses.repository.js';
import { pageImagesOf } from './page-images.js';

// A file as it came with an upload: its bytes and the name it has on the machine of the user.
export interface UploadedFile {
  readonly bytes: Uint8Array;
  readonly originalName: string;
}

export function fileTooLarge(): AppError {
  return new AppError({ code: 'FILE_TOO_LARGE', status: 400, message: FILE_TOO_LARGE_MESSAGE });
}

// The notes an expense gets from the result of its scan: the note of the document for the whole expense, and, for a
// file longer than the scan reads, how much of it was scanned.
function notesOf(result: ScanResult, pageCount: number, scannedPages: number): ScanNote[] {
  const notes: ScanNote[] = [];
  const note = result.documents[0]?.note ?? null;
  if (note !== null) notes.push({ field: null, severity: 'warning', text: note });
  if (pageCount > scannedPages) notes.push(scanCutNote(pageCount, scannedPages));
  return notes;
}

// The expenses of a company (GLOSSARY „Разход“): the only writer of the documents with the direction `expense`
// (ADR-0004). An uploaded file becomes an expense „Сканира се“; the job of the queue documents.scan makes the images
// of its pages, asks the scanner and leaves the expense „Чака потвърждение“.
@Injectable()
export class ExpensesService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly jobs: Jobs,
    private readonly files: FilesService,
    @Inject(EXPENSE_SCANNER) private readonly scanner: ExpenseScanner,
  ) {}

  // POST /companies/{companyId}/expenses with Idempotency-Key: keeps the file, adds an expense „Сканира се“ and sends
  // its scan, all in one transaction. A file the company already has an expense of (the same bytes) adds nothing and
  // answers with that expense. What the file is, is read from its bytes: a PDF, a JPG or a PNG, not empty, up to 20 MB.
  async upload(user: AuthUser, companyId: string, file: UploadedFile | null, key: string): Promise<unknown> {
    if (file === null) throw new AppError({ code: 'FILE_NOT_UPLOADED', status: 422, message: FILE_NOT_UPLOADED_MESSAGE });
    if (file.bytes.byteLength === 0) throw new AppError({ code: 'FILE_EMPTY', status: 400, message: FILE_EMPTY_MESSAGE });
    if (file.bytes.byteLength > EXPENSE_FILE_MAX_BYTES) throw fileTooLarge();
    const mime = expenseFileTypeOf(file.bytes);
    if (mime === null) throw new AppError({ code: 'UNSUPPORTED_FILE_TYPE', status: 400, message: UNSUPPORTED_FILE_TYPE_MESSAGE });

    const at = this.clock.now();
    const sha256 = createHash('sha256').update(file.bytes).digest('hex');
    const request = { key, action: `POST /companies/${companyId}/expenses`, body: { sha256, name: file.originalName }, companyId, at };
    return this.db.withCompanyTx({ userId: user.id, companyId }, (tx) =>
      withIdempotency(tx, request, 200, async (): Promise<UploadedExpense> => {
        const stored = await this.files.store(tx, { bytes: file.bytes, mime, originalName: file.originalName });
        await repository.lockFile(tx, stored.id);
        const known = await repository.findExpenseOfFile(tx, stored.id);
        if (known !== null) return { expenseId: known.id, status: known.status, alreadyUploaded: true };
        const id = uuidV7(at.getTime());
        await repository.insertScanningExpense(tx, { id, at, fileId: stored.id, receivedDate: sofiaDate(at) });
        await this.jobs.enqueueExpenseScan(tx, id);
        return { expenseId: id, status: 'scanning', alreadyUploaded: false };
      }),
    );
  }

  // GET /companies/{companyId}/expenses/pending: what is being scanned or awaits a confirmation, from the newest
  // upload down, each with the image of its first page once the job has made it, and how many errors and warnings it
  // has. The addresses of the images are signed after the transaction: it is a network call.
  async pending(user: AuthUser, companyId: string, apiOrigin: string): Promise<PendingExpenses> {
    const { rows, names, firstPages } = await this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const rows = await repository.listPendingExpenses(tx);
      const fileIds = [...new Set(rows.map((row) => row.fileId))];
      const files = await filesQueries.list(tx, fileIds);
      return { rows, names: new Map(files.map((file) => [file.id, file.originalName])), firstPages: await this.files.firstPagesOf(tx, fileIds) };
    });
    const urls = await this.files.signedUrlsOf(firstPages.map((page) => page.image), apiOrigin);
    const pageOfFile = new Map(firstPages.map((page, at) => [page.fileId, { page, signed: urls[at] }]));
    const items = rows.map((row): PendingExpense => {
      const first = pageOfFile.get(row.fileId);
      const counts = problemCounts(expenseProblems(row));
      return {
        id: row.id,
        status: row.status,
        fileName: names.get(row.fileId) ?? '',
        uploadedAt: row.uploadedAt.toISOString(),
        firstPage: first?.signed === undefined ? null : { ...first.signed, width: first.page.width, height: first.page.height },
        kind: row.kind,
        supplierName: row.supplierName,
        number: row.number,
        issueDate: row.issueDate,
        currency: row.currency,
        grossCents: row.grossCents,
        // While the scan runs nothing is read yet, so nothing is flagged yet.
        errorCount: row.status === 'scanning' ? 0 : counts.errors,
        warningCount: row.status === 'scanning' ? 0 : counts.warnings,
      };
    });
    return { items };
  }

  // The job of the queue documents.scan. An attempt that fails is tried again by the settings of the queue; after the
  // last one the file is not lost: the expense awaits a confirmation with empty fields and the note that the scan
  // failed.
  async scan(data: ExpenseScanData, lastAttempt: boolean): Promise<void> {
    try {
      await this.scanOnce(data);
    } catch (error) {
      if (!lastAttempt) throw error;
      jobLog.warn({ event: 'expense.scan-failed', companyId: data.companyId, documentId: data.documentId, error: safeErrorText(error) });
      await this.finish(data, [SCAN_FAILED_NOTE]);
    }
  }

  // One attempt: the images of the pages of the file (made once, kept as files, the same ones for the scan and for the
  // screen), then the scanner, then the result on the expense. An expense that is no longer being scanned is left as it
  // is, so a job that runs again does nothing. The storage and the scanner are asked outside a transaction.
  private async scanOnce({ companyId, documentId }: ExpenseScanData): Promise<void> {
    const found = await this.db.withSystemCompanyTx(companyId, async (tx) => {
      const expense = await repository.findExpenseToScan(tx, documentId);
      if (expense === null || expense.status !== 'scanning') return null;
      const file = await filesQueries.get(tx, expense.fileId);
      const company = await companiesQueries.issuer(tx);
      if (file === null || company === null) throw new Error('documents.scan: the file or the company of the expense is not there');
      return { expense, file, company, kept: await this.files.pagesOf(tx, file.id) };
    });
    if (found === null) return;
    const { expense, file, company, kept } = found;

    let pages: ScanPage[];
    let pageCount: number;
    if (kept.length > 0) {
      pageCount = kept[0]?.pageCount ?? kept.length;
      pages = [];
      for (const page of kept) {
        pages.push({ pageNumber: page.pageNumber, bytes: await this.files.contentOf(page.image), mime: page.image.mime, width: page.width, height: page.height });
      }
    } else {
      const images = await pageImagesOf({ bytes: await this.files.contentOf(file), mime: file.mime }, SCAN_MAX_PAGES);
      pageCount = images.pageCount;
      pages = [...images.pages];
      await this.db.withSystemCompanyTx(companyId, (tx) =>
        this.files.storePagesForJob(tx, file.id, images.pages.map((page) => ({ ...page, pageCount })), expense.createdBy),
      );
    }

    const result = scanResultSchema.parse(
      await this.scanner.scan({ pages, pageCount, company: { name: company.name ?? '', eik: company.eik, vatNumber: company.vatNumber } }),
    );
    await this.finish({ companyId, documentId }, notesOf(result, pageCount, pages.length));
  }

  private async finish({ companyId, documentId }: ExpenseScanData, notes: readonly ScanNote[]): Promise<void> {
    const at = this.clock.now();
    await this.db.withSystemCompanyTx(companyId, (tx) => repository.finishScan(tx, documentId, notes, at));
  }
}
