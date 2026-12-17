import type { ConfirmedSupplier, ExpenseEuro, ExpenseFields, ExpenseLine, ExpenseParty, ExpenseSum, FieldSource, ScanNote, SupplierCheck } from '@invoicely/domain/expense';
import type { ExpenseKind, ExpenseStatus } from '@invoicely/shared';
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

// A side of the document as printed in it: the supplier (`counterparty_snapshot`) and the recipient the scan read
// (`issuer_snapshot`: the side of the own company). A counterparty of the company comes only at the confirmation.
export interface PrintedParty {
  readonly name?: string | null;
  readonly eik?: string | null;
  readonly vatNumber?: string | null;
  readonly country?: string | null;
}

// An expense as it is kept, without its lines by rate.
export interface ExpenseRow {
  readonly id: string;
  readonly version: number;
  readonly status: ExpenseStatus;
  readonly uploadedAt: Date;
  readonly fileId: string;
  readonly kind: ExpenseKind;
  readonly supplier: PrintedParty | null;
  readonly supplierIban: string | null;
  readonly recipient: PrintedParty | null;
  readonly number: string | null;
  readonly issueDate: string | null;
  readonly taxEventDate: string | null;
  readonly receivedDate: string | null;
  readonly dueDate: string | null;
  readonly description: string | null;
  readonly correctedNumber: string | null;
  readonly correctedIssueDate: string | null;
  readonly currency: string;
  readonly grossCents: number | null;
  readonly scanNotes: readonly ScanNote[];
  readonly fieldSources: Readonly<Record<string, FieldSource>>;
  readonly dismissed: readonly string[];
  readonly supplierCheck: SupplierCheck | null;
  // The rate a confirmed expense in another currency keeps (numeric(18,6) as text: "1.084200") and the day it is of.
  readonly fxRate: string | null;
  readonly fxRateDate: string | null;
}

const EXPENSE_COLUMNS = `d.id::text as id, d.version, d.status, d.created_at as "uploadedAt", d.file_id::text as "fileId", d.kind,
    d.counterparty_snapshot as supplier, d.supplier_iban as "supplierIban", d.issuer_snapshot as recipient, d.number,
    d.issue_date::text as "issueDate", d.tax_event_date::text as "taxEventDate", d.received_date::text as "receivedDate",
    d.due_date::text as "dueDate", d.description, d.corrected_number as "correctedNumber",
    d.corrected_issue_date::text as "correctedIssueDate", d.currency, d.gross_cents::float8 as "grossCents",
    d.scan_notes as "scanNotes", d.field_sources as "fieldSources", d.dismissed_problems as dismissed,
    d.supplier_check as "supplierCheck", d.fx_rate::text as "fxRate", d.fx_rate_date::text as "fxRateDate"`;

// What is being scanned or awaits a confirmation, from the newest upload down. The supplier is the one printed in the
// document (the snapshot of the counterparty), not a counterparty of the company: that comes at the confirmation.
export async function listPendingExpenses(tx: CompanyTx): Promise<ExpenseRow[]> {
  return tx.query<ExpenseRow>(
    `select ${EXPENSE_COLUMNS}
       from app.documents d
      where d.company_id = $1 and d.direction = 'expense' and d.status in ('scanning', 'awaiting_confirmation')
        and d.file_id is not null
      order by d.created_at desc, d.id desc`,
    [tx.companyId],
  );
}

// The expense `id` of the company; null when the company has none (an expense of another company is not there: RLS
// and the condition). With `lock` its row is held until the end of the transaction.
export async function findExpense(tx: CompanyTx, id: string, lock = false): Promise<ExpenseRow | null> {
  const rows = await tx.query<ExpenseRow>(
    `select ${EXPENSE_COLUMNS}
       from app.documents d
      where d.company_id = $1 and d.id = $2 and d.direction = 'expense' and d.file_id is not null${lock ? ' for update' : ''}`,
    [tx.companyId, id],
  );
  return rows[0] ?? null;
}

export interface ExpenseLineRow extends ExpenseLine {
  readonly documentId: string;
}

// The lines by rate of the expenses `ids`, each expense's in the order they were added.
export async function findExpenseLines(tx: CompanyTx, ids: readonly string[]): Promise<ExpenseLineRow[]> {
  if (ids.length === 0) return [];
  return tx.query<ExpenseLineRow>(
    `select t.document_id::text as "documentId", t.vat_treatment_id::text as "treatmentId", t.net_cents::float8 as "netCents",
            t.vat_cents::float8 as "vatCents"
       from app.document_vat_totals t
      where t.company_id = $1 and t.document_id = any($2::uuid[])
      order by t.document_id, t.id`,
    [tx.companyId, ids],
  );
}

// For each of the expenses `ids`: the other expenses of the company with the same number from the same supplier (by
// the ЕИК, else by the VAT number, else, with neither, by the name), not rejected. Of two such expenses the second is
// the duplicate: the other one is confirmed already or was uploaded before it.
export async function findDuplicates(tx: CompanyTx, ids: readonly string[]): Promise<{ readonly id: string; readonly otherId: string }[]> {
  if (ids.length === 0) return [];
  return tx.query<{ id: string; otherId: string }>(
    `select d.id::text as id, o.id::text as "otherId"
       from app.documents d
       join app.documents o
         on o.company_id = d.company_id and o.direction = 'expense' and o.id <> d.id
        and o.status in ('awaiting_confirmation', 'confirmed')
        and (o.status = 'confirmed' or (o.created_at, o.id) < (d.created_at, d.id))
        and lower(btrim(o.number)) = lower(btrim(d.number))
        and case
              when d.counterparty_snapshot ->> 'eik' is not null then o.counterparty_snapshot ->> 'eik' = d.counterparty_snapshot ->> 'eik'
              when d.counterparty_snapshot ->> 'vatNumber' is not null then o.counterparty_snapshot ->> 'vatNumber' = d.counterparty_snapshot ->> 'vatNumber'
              else o.counterparty_snapshot ->> 'eik' is null and o.counterparty_snapshot ->> 'vatNumber' is null
                   and lower(btrim(o.counterparty_snapshot ->> 'name')) = lower(btrim(d.counterparty_snapshot ->> 'name'))
            end
      where d.company_id = $1 and d.id = any($2::uuid[]) and d.number is not null
      order by o.created_at, o.id`,
    [tx.companyId, ids],
  );
}

// What a change of the form, or „Вярно е“, writes on an expense.
export interface ExpenseChange {
  readonly fields: ExpenseFields;
  readonly netCents: number | null;
  readonly vatCents: number | null;
  readonly scanNotes: readonly ScanNote[];
  readonly fieldSources: Readonly<Record<string, FieldSource>>;
  readonly dismissed: readonly string[];
  // The answer of VIES is dropped: the supplier it was for is another one now.
  readonly dropSupplierCheck: boolean;
}

// Writes the change when the version is still `version` and raises it by 1; false when it is another one. The supplier
// is written into the snapshot of the counterparty as printed: what else the snapshot holds (the address the scan
// read) stays.
export async function updateExpense(tx: CompanyTx, id: string, version: number, change: ExpenseChange, at: Date): Promise<boolean> {
  const f = change.fields;
  const supplier = { name: f.supplierName, eik: f.supplierEik, vatNumber: f.supplierVatNumber, country: f.supplierCountry };
  const rows = await tx.query<{ id: string }>(
    `update app.documents
        set kind = $4, counterparty_snapshot = coalesce(counterparty_snapshot, '{}'::jsonb) || $5::jsonb, supplier_iban = $6,
            number = $7, issue_date = $8, tax_event_date = $9, received_date = $10, due_date = $11, description = $12,
            corrected_number = $13, corrected_issue_date = $14, currency = $15, gross_cents = $16, net_cents = $17,
            vat_cents = $18, scan_notes = $19::jsonb, field_sources = $20::jsonb, dismissed_problems = $21::jsonb,
            supplier_check = case when $22::boolean then null else supplier_check end,
            updated_at = $23, version = version + 1
      where company_id = $1 and id = $2 and direction = 'expense' and version = $3
      returning id::text as id`,
    [
      tx.companyId, id, version, f.kind, JSON.stringify(supplier), f.supplierIban, f.number, f.issueDate, f.taxEventDate, f.receivedDate,
      f.dueDate, f.description, f.correctedNumber, f.correctedIssueDate, f.currency, f.grossCents, change.netCents, change.vatCents,
      JSON.stringify(change.scanNotes), JSON.stringify(change.fieldSources), JSON.stringify(change.dismissed), change.dropSupplierCheck, at,
    ],
  );
  return rows.length === 1;
}

// The lines by rate of an expense, as typed: the ones before go and these take their place, in their order. The sums in
// euro come at the confirmation.
export async function replaceExpenseLines(
  tx: CompanyTx,
  documentId: string,
  lines: readonly (ExpenseLine & { readonly id: string; readonly rateBp: number | null })[],
  at: Date,
): Promise<void> {
  await tx.query('delete from app.document_vat_totals where company_id = $1 and document_id = $2', [tx.companyId, documentId]);
  if (lines.length === 0) return;
  await tx.query(
    `insert into app.document_vat_totals
       (id, created_at, created_by, company_id, document_id, vat_treatment_id, rate_bp, net_cents, vat_cents, net_eur_cents, vat_eur_cents)
     select t.id, $3, $4, $1, $2, t.vat_treatment_id, t.rate_bp, t.net_cents, t.vat_cents, null, null
       from jsonb_to_recordset($5::jsonb) as t(id uuid, vat_treatment_id uuid, rate_bp integer, net_cents bigint, vat_cents bigint)`,
    [
      tx.companyId,
      documentId,
      at,
      tx.userId,
      JSON.stringify(lines.map((line) => ({ id: line.id, vat_treatment_id: line.treatmentId, rate_bp: line.rateBp, net_cents: line.netCents, vat_cents: line.vatCents }))),
    ],
  );
}

// What VIES said of the supplier of an expense that still awaits a confirmation. Not a change of a person: the version
// stays, so the form the person has open is not refused for it.
export async function saveSupplierCheck(tx: CompanyTx, id: string, check: SupplierCheck): Promise<void> {
  await tx.query(
    `update app.documents set supplier_check = $3::jsonb
      where company_id = $1 and id = $2 and direction = 'expense' and status = 'awaiting_confirmation'`,
    [tx.companyId, id, JSON.stringify(check)],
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

// What „Потвърди“ writes on an expense.
export interface ExpenseConfirmation {
  readonly supplier: ConfirmedSupplier;
  readonly recipient: ExpenseParty;
  readonly euro: ExpenseEuro;
  readonly counterpartyId: string;
}

// The expense becomes „Потвърден“ when it still awaits a confirmation in the version `version`; false when it does
// not. It keeps the snapshot of its two sides as printed (what else the snapshot of the supplier holds stays), the
// counterparty of the company its supplier is, its sums in euro with the rate of the ECB they were made by, and that it
// was confirmed. Each line by rate gets its sums in euro.
export async function confirmExpense(tx: CompanyTx, id: string, version: number, confirmation: ExpenseConfirmation, at: Date): Promise<boolean> {
  const { supplier, recipient, euro } = confirmation;
  const printed = { name: supplier.name, eik: supplier.eik, vatNumber: supplier.vatNumber, country: supplier.country };
  const rows = await tx.query<{ id: string }>(
    `update app.documents
        set status = 'confirmed', ever_confirmed = true, counterparty_id = $4,
            counterparty_snapshot = coalesce(counterparty_snapshot, '{}'::jsonb) || $5::jsonb, issuer_snapshot = $6::jsonb,
            fx_rate = $7::numeric, fx_rate_date = $8::date, fx_rate_source = case when $7::numeric is null then null else 'ecb' end,
            net_eur_cents = $9, vat_eur_cents = $10, gross_eur_cents = $11, updated_at = $12, version = version + 1
      where company_id = $1 and id = $2 and direction = 'expense' and version = $3 and status = 'awaiting_confirmation'
      returning id::text as id`,
    [
      tx.companyId, id, version, confirmation.counterpartyId, JSON.stringify(printed), JSON.stringify(recipient), euro.rate, euro.rateDate,
      euro.netEurCents, euro.vatEurCents, euro.grossEurCents, at,
    ],
  );
  if (rows.length !== 1) return false;
  await tx.query(
    `update app.document_vat_totals t
        set net_eur_cents = l.net_eur_cents, vat_eur_cents = l.vat_eur_cents
       from jsonb_to_recordset($3::jsonb) as l(vat_treatment_id uuid, net_eur_cents bigint, vat_eur_cents bigint)
      where t.company_id = $1 and t.document_id = $2 and t.vat_treatment_id = l.vat_treatment_id`,
    [tx.companyId, id, JSON.stringify(euro.lines.map((line) => ({ vat_treatment_id: line.treatmentId, net_eur_cents: line.netEurCents, vat_eur_cents: line.vatEurCents })))],
  );
  return true;
}

// A confirmed expense as the table „Потвърдени“ lists it. The supplier is the one of its snapshot.
export interface ConfirmedExpenseRow {
  readonly id: string;
  readonly kind: ExpenseKind;
  readonly number: string;
  readonly issueDate: string;
  readonly supplierName: string;
  readonly currency: string;
  readonly grossCents: number;
}

// Where a page of the table starts: after the expense with this date of issue and id, the last one of the page before.
export interface ConfirmedExpensesPosition {
  readonly issueDate: string;
  readonly id: string;
}

// One page of the table, after the place `after`: from the newest date of issue down, in a day from the newest upload
// down (an id is a UUID v7, so it grows with the time).
export async function listConfirmedExpenses(tx: CompanyTx, page: { readonly after: ConfirmedExpensesPosition | null; readonly limit: number }): Promise<ConfirmedExpenseRow[]> {
  return tx.query<ConfirmedExpenseRow>(
    `select d.id::text as id, d.kind, d.number, d.issue_date::text as "issueDate", coalesce(d.counterparty_snapshot ->> 'name', '') as "supplierName",
            d.currency, d.gross_cents::float8 as "grossCents"
       from app.documents d
      where d.company_id = $1 and d.direction = 'expense' and d.status = 'confirmed'
        and ($2::date is null or (d.issue_date, d.id) < ($2::date, $3::uuid))
      order by d.issue_date desc, d.id desc
      limit $4`,
    [tx.companyId, page.after?.issueDate ?? null, page.after?.id ?? null, page.limit],
  );
}

export interface ExpenseMonthSum extends ExpenseSum {
  readonly month: string;
}

// The sums in euro of the confirmed expenses of the whole months `months` ('YYYY-MM'), not of the rows of a page: by
// month and kind, the sums printed with a minus apart from the others, so the rule gives each its sign.
export async function sumConfirmedByMonth(tx: CompanyTx, months: readonly string[]): Promise<ExpenseMonthSum[]> {
  if (months.length === 0) return [];
  return tx.query<ExpenseMonthSum>(
    `select to_char(d.issue_date, 'YYYY-MM') as month, d.kind, d.status, sum(d.gross_eur_cents)::float8 as "grossEurCents"
       from app.documents d
      where d.company_id = $1 and d.direction = 'expense' and d.status = 'confirmed'
        and to_char(d.issue_date, 'YYYY-MM') = any($2::text[])
      group by 1, 2, 3, d.gross_eur_cents < 0`,
    [tx.companyId, months],
  );
}
