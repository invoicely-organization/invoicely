import type { ScanNote } from '@invoicely/domain/expense';
import type { ExpenseKind, ExpenseStatus, PendingExpenseStatus } from '@invoicely/shared';
import type { CompanyTx, SystemCompanyTx } from '../../common/db/index.js';

// The queries of module documents on the expenses: the documents with the direction `expense` (GLOSSARY „Разход“).
// Private to the module. RLS shows the rows of the company of the transaction only; every query also names it.

// Two uploads of one file at the same time: the second waits here for the first, so the file gets one expense.
export async function lockFile(tx: CompanyTx, fileId: string): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.expense-file:' || $1, 0))", [fileId]);
}

export interface ExpenseOfFile {
  readonly id: string;
  readonly status: ExpenseStatus;
}

// The expense of the file `fileId`, the newest when the file has several (a file with several documents); null when
// the file has none.
export async function findExpenseOfFile(tx: CompanyTx, fileId: string): Promise<ExpenseOfFile | null> {
  const rows = await tx.query<ExpenseOfFile>(
    `select d.id::text as id, d.status
       from app.documents d
      where d.company_id = $1 and d.direction = 'expense' and d.file_id = $2
      order by d.created_at desc, d.id desc
      limit 1`,
    [tx.companyId, fileId],
  );
  return rows[0] ?? null;
}

// A new expense of an uploaded file, „Сканира се“: nothing of it is known but the file and the day it was received.
// It has no sums (null, not 0,00), and its sums are the ones printed in the document, never worked out (ADR-0003).
export async function insertScanningExpense(
  tx: CompanyTx,
  expense: { readonly id: string; readonly at: Date; readonly fileId: string; readonly receivedDate: string },
): Promise<void> {
  await tx.query(
    `insert into app.documents
       (id, created_at, created_by, updated_at, company_id, direction, kind, status, source, totals_source, file_id,
        received_date, net_cents, vat_cents, gross_cents)
     values ($1, $2, $3, $2, $4, 'expense', 'invoice', 'scanning', 'upload', 'printed', $5, $6, null, null, null)`,
    [expense.id, expense.at, tx.userId, tx.companyId, expense.fileId, expense.receivedDate],
  );
}

export interface PendingExpenseRow {
  readonly id: string;
  readonly status: PendingExpenseStatus;
  readonly uploadedAt: Date;
  readonly fileId: string;
  readonly kind: ExpenseKind;
  readonly supplierName: string | null;
  readonly number: string | null;
  readonly issueDate: string | null;
  readonly currency: string;
  readonly netCents: number | null;
  readonly grossCents: number | null;
  readonly scanNotes: readonly ScanNote[];
}

// What is being scanned or awaits a confirmation, from the newest upload down. The supplier is the one printed in the
// document (the snapshot of the counterparty), not a counterparty of the company: that comes at the confirmation.
export async function listPendingExpenses(tx: CompanyTx): Promise<PendingExpenseRow[]> {
  return tx.query<PendingExpenseRow>(
    `select d.id::text as id, d.status, d.created_at as "uploadedAt", d.file_id::text as "fileId", d.kind,
            d.counterparty_snapshot ->> 'name' as "supplierName", d.number, d.issue_date::text as "issueDate", d.currency,
            d.net_cents::float8 as "netCents", d.gross_cents::float8 as "grossCents", d.scan_notes as "scanNotes"
       from app.documents d
      where d.company_id = $1 and d.direction = 'expense' and d.status in ('scanning', 'awaiting_confirmation')
        and d.file_id is not null
      order by d.created_at desc, d.id desc`,
    [tx.companyId],
  );
}

export interface ExpenseToScan {
  readonly id: string;
  readonly status: ExpenseStatus;
  readonly fileId: string;
  // Who uploaded the file: the images of its pages are kept in his name.
  readonly createdBy: string;
}

export async function findExpenseToScan(tx: SystemCompanyTx, id: string): Promise<ExpenseToScan | null> {
  const rows = await tx.query<ExpenseToScan>(
    `select d.id::text as id, d.status, d.file_id::text as "fileId", d.created_by::text as "createdBy"
       from app.documents d
      where d.company_id = $1 and d.id = $2 and d.direction = 'expense' and d.file_id is not null`,
    [tx.companyId, id],
  );
  return rows[0] ?? null;
}

// The end of a scan: the expense awaits a confirmation, with the notes of the scan. Only an expense that is still being
// scanned: a job that runs again after its end changes nothing.
export async function finishScan(tx: SystemCompanyTx, id: string, notes: readonly ScanNote[], at: Date): Promise<void> {
  await tx.query(
    `update app.documents
        set status = 'awaiting_confirmation', scan_notes = $3::jsonb, updated_at = $4, version = version + 1
      where company_id = $1 and id = $2 and direction = 'expense' and status = 'scanning'`,
    [tx.companyId, id, JSON.stringify(notes), at],
  );
}
