import { recipientOf } from '@invoicely/domain/expense';
import type { ConfirmedSupplier, ExpenseEuro, ExpenseFields, RateLine, ExpenseParty, ExpenseSum, FieldSource, ScanNote, ScannedExpense, SupplierCheck } from '@invoicely/domain/expense';
import type { ExpenseKind, ExpenseRejectReason, ExpenseStatus, FxRateSource } from '@invoicely/shared';
import type { AiCompanyTx, CompanyTx, SystemCompanyTx } from '../../common/db/index.js';

// The queries of module documents on the expenses: the documents with the direction `expense` (GLOSSARY „Разход“).
// Private to the module. RLS shows the rows of the company of the transaction only; every query also names it.

// Two uploads of one file at the same time: the second waits here for the first, so the file gets one expense. Two
// scans of one file wait the same way, so a document of the file gets one expense.
export async function lockFile(tx: CompanyTx | AiCompanyTx, fileId: string): Promise<void> {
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
// It has no kind, no currency and no sums (null, not an invoice in euro of 0,00): none of them is guessed. Its sums are
// the ones printed in the document, never worked out (ADR-0003).
export async function insertScanningExpense(
  tx: CompanyTx,
  expense: { readonly id: string; readonly at: Date; readonly fileId: string; readonly receivedDate: string },
): Promise<void> {
  await tx.query(
    `insert into app.documents
       (id, created_at, created_by, updated_at, company_id, direction, kind, currency, status, source, totals_source, file_id,
        received_date, net_cents, vat_cents, gross_cents)
     values ($1, $2, $3, $2, $4, 'expense', null, null, 'scanning', 'upload', 'printed', $5, $6, null, null, null)`,
    [expense.id, expense.at, tx.userId, tx.companyId, expense.fileId, expense.receivedDate],
  );
}

// A side of the document as printed in it: the supplier (`counterparty_snapshot`) and the recipient (`issuer_snapshot`:
// the side of the own company), each as the scan read it or a person corrected it. The supplier has its address too:
// on one line as printed (`address`, only a scan writes it), and in the parts a counterparty keeps it in. A
// counterparty of the company comes only at the confirmation.
export interface PrintedParty {
  readonly name?: string | null;
  readonly eik?: string | null;
  readonly vatNumber?: string | null;
  readonly country?: string | null;
  readonly street?: string | null;
  readonly streetNumber?: string | null;
  readonly city?: string | null;
  readonly postalCode?: string | null;
  readonly region?: string | null;
}

// The supplier and the recipient of the form as the two snapshots keep them; no recipient at all: null.
function printedSides(f: ExpenseFields): { readonly supplier: PrintedParty; readonly recipient: ExpenseParty | null } {
  return {
    supplier: {
      name: f.supplierName, eik: f.supplierEik, vatNumber: f.supplierVatNumber, country: f.supplierCountry,
      street: f.supplierStreet, streetNumber: f.supplierStreetNumber, city: f.supplierCity, postalCode: f.supplierPostalCode, region: f.supplierRegion,
    },
    recipient: recipientOf(f),
  };
}

// An expense as it is kept, without its lines by rate.
export interface ExpenseRow {
  readonly id: string;
  readonly version: number;
  readonly status: ExpenseStatus;
  readonly uploadedAt: Date;
  readonly fileId: string;
  readonly kind: ExpenseKind | null;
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
  readonly currency: string | null;
  readonly grossCents: number | null;
  readonly scanNotes: readonly ScanNote[];
  readonly fieldSources: Readonly<Record<string, FieldSource>>;
  readonly dismissed: readonly string[];
  readonly supplierCheck: SupplierCheck | null;
  // The rate a confirmed expense in another currency keeps (numeric(18,6) as text: "1.084200") and the day it is of.
  readonly fxRate: string | null;
  readonly fxRateDate: string | null;
  readonly fxRateSource: FxRateSource | null;
  // The pages of the file that are its own; null: every page of the file.
  readonly pageNumbers: readonly number[] | null;
  // It was confirmed at some time.
  readonly everConfirmed: boolean;
  // Of a rejected one: why, and the text of the reason `other`.
  readonly rejectReason: ExpenseRejectReason | null;
  readonly rejectReasonText: string | null;
  // It is being scanned again after it was confirmed: the scan replaces none of its values.
  readonly compareScan: boolean;
}

const EXPENSE_COLUMNS = `d.id::text as id, d.version, d.status, d.created_at as "uploadedAt", d.file_id::text as "fileId", d.kind,
    d.counterparty_snapshot as supplier, d.supplier_iban as "supplierIban", d.issuer_snapshot as recipient, d.number,
    d.issue_date::text as "issueDate", d.tax_event_date::text as "taxEventDate", d.received_date::text as "receivedDate",
    d.due_date::text as "dueDate", d.description, d.corrected_number as "correctedNumber",
    d.corrected_issue_date::text as "correctedIssueDate", d.currency, d.gross_cents::float8 as "grossCents",
    d.scan_notes as "scanNotes", d.field_sources as "fieldSources", d.dismissed_problems as dismissed,
    d.supplier_check as "supplierCheck", d.fx_rate::text as "fxRate", d.fx_rate_date::text as "fxRateDate", d.fx_rate_source as "fxRateSource", d.page_numbers as "pageNumbers",
    d.ever_confirmed as "everConfirmed", d.reject_reason as "rejectReason", d.reject_reason_text as "rejectReasonText", d.compare_scan as "compareScan"`;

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
export async function findExpense(tx: CompanyTx | SystemCompanyTx | AiCompanyTx, id: string, lock = false): Promise<ExpenseRow | null> {
  const rows = await tx.query<ExpenseRow>(
    `select ${EXPENSE_COLUMNS}
       from app.documents d
      where d.company_id = $1 and d.id = $2 and d.direction = 'expense' and d.file_id is not null${lock ? ' for update' : ''}`,
    [tx.companyId, id],
  );
  return rows[0] ?? null;
}

export interface RateLineRow extends RateLine {
  readonly documentId: string;
}

// The lines by rate of the expenses `ids`, each expense's in the order they were added.
export async function findRateLines(tx: CompanyTx | AiCompanyTx, ids: readonly string[]): Promise<RateLineRow[]> {
  if (ids.length === 0) return [];
  return tx.query<RateLineRow>(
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
// is written into the snapshot of the counterparty as printed: what else the snapshot holds (the address on one line,
// as the scan read it) stays. The recipient is written as the form has it.
export async function updateExpense(tx: CompanyTx, id: string, version: number, change: ExpenseChange, at: Date): Promise<boolean> {
  const f = change.fields;
  const { supplier, recipient } = printedSides(f);
  const rows = await tx.query<{ id: string }>(
    `update app.documents
        set kind = $4, counterparty_snapshot = coalesce(counterparty_snapshot, '{}'::jsonb) || $5::jsonb, supplier_iban = $6,
            issuer_snapshot = $24::jsonb,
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
      recipient === null ? null : JSON.stringify(recipient),
    ],
  );
  return rows.length === 1;
}

// The lines by rate of an expense, as typed: the ones before go and these take their place, in their order. The sums in
// euro come at the confirmation.
// `createdBy`: the person who typed them, or, of the lines a scan read, the one who uploaded the file.
export async function replaceRateLines(
  tx: CompanyTx | AiCompanyTx,
  documentId: string,
  lines: readonly (RateLine & { readonly id: string; readonly rateBp: number | null })[],
  at: Date,
  createdBy: string,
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
      createdBy,
      JSON.stringify(lines.map((line) => ({ id: line.id, vat_treatment_id: line.treatmentId, rate_bp: line.rateBp, net_cents: line.netCents, vat_cents: line.vatCents }))),
    ],
  );
}

// What VIES said of the supplier of an expense that still awaits a confirmation. Not a change of a person: the version
// stays, so the form the person has open is not refused for it.
export async function saveSupplierCheck(tx: CompanyTx | SystemCompanyTx, id: string, check: SupplierCheck): Promise<void> {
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
  // Who uploaded the file: the images of its pages, and what a scan adds, are kept in his name.
  readonly createdBy: string;
  readonly receivedDate: string | null;
  readonly scanNotes: readonly ScanNote[];
  // The pages of the file that are its own; null before its first scan.
  readonly pageNumbers: readonly number[] | null;
  // It was confirmed when „Сканирай наново“ was asked: the scan replaces none of its values.
  readonly compareScan: boolean;
}

// The expense `id` as its scan reads it. With `lock` its row is held until the end of the transaction.
export async function findExpenseToScan(tx: SystemCompanyTx | AiCompanyTx, id: string, lock = false): Promise<ExpenseToScan | null> {
  const rows = await tx.query<ExpenseToScan>(
    `select d.id::text as id, d.status, d.file_id::text as "fileId", d.created_by::text as "createdBy",
            d.received_date::text as "receivedDate", d.scan_notes as "scanNotes", d.page_numbers as "pageNumbers",
            d.compare_scan as "compareScan"
       from app.documents d
      where d.company_id = $1 and d.id = $2 and d.direction = 'expense' and d.file_id is not null${lock ? ' for update' : ''}`,
    [tx.companyId, id],
  );
  return rows[0] ?? null;
}

// The pages of the file `fileId` that the other expenses of the file have: of every one, a rejected one too, so a
// document a person rejected does not come back as a new expense at a scan again.
export async function findPagesOfOtherExpenses(tx: AiCompanyTx, fileId: string, id: string): Promise<number[]> {
  const rows = await tx.query<{ page: number }>(
    `select distinct page
       from app.documents d, unnest(d.page_numbers) as page
      where d.company_id = $1 and d.direction = 'expense' and d.file_id = $2 and d.id <> $3
      order by page`,
    [tx.companyId, fileId, id],
  );
  return rows.map((row) => row.page);
}

// A new expense of another document of a scanned file, „Сканира се“ until the scan is written on it in the same
// transaction. It is of the day and of the person of the upload of the file.
export async function insertExpenseOfScan(
  tx: AiCompanyTx,
  expense: { readonly id: string; readonly at: Date; readonly fileId: string; readonly receivedDate: string | null; readonly createdBy: string },
): Promise<void> {
  await tx.query(
    `insert into app.documents
       (id, created_at, created_by, updated_at, company_id, direction, kind, currency, status, source, totals_source, file_id,
        received_date, net_cents, vat_cents, gross_cents)
     values ($1, $2, $3, $2, $4, 'expense', null, null, 'scanning', 'upload', 'printed', $5, $6, null, null, null)`,
    [expense.id, expense.at, expense.createdBy, tx.companyId, expense.fileId, expense.receivedDate],
  );
}

// The result of a scan on an expense that is being scanned: it awaits a confirmation with what the scan read, the
// values before it replaced. The day it was received stays. What a person marked „Вярно е“ was of the values before:
// it goes. The answer of VIES is the one for the supplier the scan read (null: none yet).
export async function writeScan(
  tx: AiCompanyTx,
  id: string,
  scanned: ScannedExpense & { readonly netCents: number | null; readonly vatCents: number | null },
  check: SupplierCheck | null,
  at: Date,
): Promise<void> {
  const f = scanned.fields;
  const sides = printedSides(f);
  const supplier = { ...sides.supplier, address: scanned.supplierAddress };
  await tx.query(
    `update app.documents
        set status = 'awaiting_confirmation', kind = $3, counterparty_snapshot = $4::jsonb, issuer_snapshot = $5::jsonb,
            supplier_iban = $6, number = $7, issue_date = $8, tax_event_date = $9, due_date = $10, description = $11,
            corrected_number = $12, corrected_issue_date = $13, currency = $14, gross_cents = $15, net_cents = $16,
            vat_cents = $17, scan_notes = $18::jsonb, field_sources = $19::jsonb, page_numbers = $20::integer[],
            dismissed_problems = '[]'::jsonb, supplier_check = $22::jsonb, compare_scan = false, updated_at = $21, version = version + 1
      where company_id = $1 and id = $2 and direction = 'expense' and status = 'scanning'`,
    [
      tx.companyId, id, f.kind, JSON.stringify(supplier), sides.recipient === null ? null : JSON.stringify(sides.recipient), f.supplierIban,
      f.number, f.issueDate, f.taxEventDate, f.dueDate, f.description, f.correctedNumber, f.correctedIssueDate, f.currency, f.grossCents,
      scanned.netCents, scanned.vatCents, JSON.stringify(scanned.scanNotes), JSON.stringify(scanned.fieldSources), [...scanned.pages], at,
      check === null ? null : JSON.stringify(check),
    ],
  );
}

// A file no scan read: the expense awaits a confirmation as it was, with the notes that say why. Only an expense that is
// still being scanned: a job that runs again after its end changes nothing.
export async function finishUnscanned(tx: SystemCompanyTx, id: string, notes: readonly ScanNote[], at: Date): Promise<void> {
  await tx.query(
    `update app.documents
        set status = 'awaiting_confirmation', scan_notes = $3::jsonb, compare_scan = false, updated_at = $4, version = version + 1
      where company_id = $1 and id = $2 and direction = 'expense' and status = 'scanning'`,
    [tx.companyId, id, JSON.stringify(notes), at],
  );
}

// The result of a scan again of an expense that was confirmed: none of its values is written. It awaits a confirmation
// as it was confirmed, with the warnings of what the scan read otherwise in the place of its notes, and what the scan
// read now kept next to those fields. What a person marked „Вярно е“ and the answer of VIES are of values that did not
// change: they stay.
export async function writeComparison(
  tx: AiCompanyTx,
  id: string,
  compared: { readonly scanNotes: readonly ScanNote[]; readonly fieldSources: Readonly<Record<string, FieldSource>> },
  at: Date,
): Promise<void> {
  await tx.query(
    `update app.documents
        set status = 'awaiting_confirmation', scan_notes = $3::jsonb, field_sources = $4::jsonb, compare_scan = false,
            updated_at = $5, version = version + 1
      where company_id = $1 and id = $2 and direction = 'expense' and status = 'scanning' and compare_scan`,
    [tx.companyId, id, JSON.stringify(compared.scanNotes), JSON.stringify(compared.fieldSources), at],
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
// counterparty of the company its supplier is, its sums in euro with the rate they were made by (of the ECB, or the
// fixed one of the lev) and where it comes from, and that it was confirmed. Each line by rate gets its sums in euro.
export async function confirmExpense(tx: CompanyTx, id: string, version: number, confirmation: ExpenseConfirmation, at: Date): Promise<boolean> {
  const { supplier, recipient, euro } = confirmation;
  const printed = { name: supplier.name, eik: supplier.eik, vatNumber: supplier.vatNumber, country: supplier.country };
  const rows = await tx.query<{ id: string }>(
    `update app.documents
        set status = 'confirmed', ever_confirmed = true, counterparty_id = $4,
            counterparty_snapshot = coalesce(counterparty_snapshot, '{}'::jsonb) || $5::jsonb, issuer_snapshot = $6::jsonb,
            fx_rate = $7::numeric, fx_rate_date = $8::date, fx_rate_source = $13,
            net_eur_cents = $9, vat_eur_cents = $10, gross_eur_cents = $11, updated_at = $12, version = version + 1
      where company_id = $1 and id = $2 and direction = 'expense' and version = $3 and status = 'awaiting_confirmation'
      returning id::text as id`,
    [
      tx.companyId, id, version, confirmation.counterpartyId, JSON.stringify(printed), JSON.stringify(recipient), euro.rate, euro.rateDate,
      euro.netEurCents, euro.vatEurCents, euro.grossEurCents, at, euro.rateSource,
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

// An expense as the table „Потвърдени“ lists it: a confirmed one, or a rejected one (which may have no kind and no
// currency: nobody read or chose them). The supplier is the one of its snapshot. `tableDate` is the date the row stands by: the date of issue, and of a rejected expense without one, the
// day it was received (the day of its upload in Sofia, when a person emptied that too).
export interface ConfirmedExpenseRow {
  readonly id: string;
  readonly kind: ExpenseKind | null;
  readonly status: 'confirmed' | 'rejected';
  readonly number: string | null;
  readonly issueDate: string | null;
  readonly tableDate: string;
  readonly supplierName: string;
  readonly fileId: string;
  readonly currency: string | null;
  readonly grossCents: number | null;
  readonly grossEurCents: number | null;
  readonly rejectReason: ExpenseRejectReason | null;
  readonly rejectReasonText: string | null;
}

// Where a page of the table starts: after the expense with this date and id, the last one of the page before.
export interface ConfirmedExpensesPosition {
  readonly tableDate: string;
  readonly id: string;
}

const TABLE_DATE = "coalesce(d.issue_date, d.received_date, (d.created_at at time zone 'Europe/Sofia')::date)";

// One page of the table, after the place `after`: from the newest date down, in a day from the newest upload down (an
// id is a UUID v7, so it grows with the time).
export async function listConfirmedExpenses(tx: CompanyTx, page: { readonly after: ConfirmedExpensesPosition | null; readonly limit: number }): Promise<ConfirmedExpenseRow[]> {
  return tx.query<ConfirmedExpenseRow>(
    `select d.id::text as id, d.kind, d.status, d.number, d.issue_date::text as "issueDate", ${TABLE_DATE}::text as "tableDate",
            coalesce(d.counterparty_snapshot ->> 'name', '') as "supplierName", d.file_id::text as "fileId",
            d.currency, d.gross_cents::float8 as "grossCents",
            d.gross_eur_cents::float8 as "grossEurCents", d.reject_reason as "rejectReason", d.reject_reason_text as "rejectReasonText"
       from app.documents d
      where d.company_id = $1 and d.direction = 'expense' and d.status in ('confirmed', 'rejected') and d.file_id is not null
        and ($2::date is null or (${TABLE_DATE}, d.id) < ($2::date, $3::uuid))
      order by ${TABLE_DATE} desc, d.id desc
      limit $4`,
    [tx.companyId, page.after?.tableDate ?? null, page.after?.id ?? null, page.limit],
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

// „Сканирай наново“: the expense is being scanned again, when its version is still `version`; false when it is another.
// Its values stay until the scan writes the new ones; with `compare` (it was confirmed) the scan will write none.
export async function startRescan(tx: CompanyTx, id: string, version: number, compare: boolean, at: Date): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.documents
        set status = 'scanning', compare_scan = $4, updated_at = $5, version = version + 1
      where company_id = $1 and id = $2 and direction = 'expense' and status in ('awaiting_confirmation', 'confirmed') and version = $3
      returning id::text as id`,
    [tx.companyId, id, version, compare, at],
  );
  return rows.length === 1;
}

// „Отхвърли“: the expense that awaits a confirmation in the version `version` is rejected, with its reason; false when
// it is another one by now.
export async function rejectExpense(tx: CompanyTx, id: string, version: number, rejection: { readonly reason: ExpenseRejectReason; readonly text: string | null }, at: Date): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.documents
        set status = 'rejected', reject_reason = $4, reject_reason_text = $5, updated_at = $6, version = version + 1
      where company_id = $1 and id = $2 and direction = 'expense' and status = 'awaiting_confirmation' and version = $3
      returning id::text as id`,
    [tx.companyId, id, version, rejection.reason, rejection.text, at],
  );
  return rows.length === 1;
}

// „Върни за проверка“ and „Поправи“: the rejected or confirmed expense in the version `version` awaits a confirmation
// again, with every value it has; a rejected one no longer has a reason. False when it is another one by now.
export async function reopenExpense(tx: CompanyTx, id: string, version: number, at: Date): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.documents
        set status = 'awaiting_confirmation', reject_reason = null, reject_reason_text = null, updated_at = $4, version = version + 1
      where company_id = $1 and id = $2 and direction = 'expense' and status in ('rejected', 'confirmed') and version = $3
      returning id::text as id`,
    [tx.companyId, id, version, at],
  );
  return rows.length === 1;
}

// An expense with its lines by rate as the database keeps them, taken out of the company: the two are deleted here and
// returned whole, every column of them. The database refuses it for an expense that was confirmed at some time.
export interface TakenExpense {
  readonly document: Record<string, unknown>;
  readonly lines: readonly Record<string, unknown>[];
}

export async function takeExpense(tx: CompanyTx, id: string): Promise<TakenExpense | null> {
  const lines = await tx.query<{ line: Record<string, unknown> }>(
    'delete from app.document_vat_totals t where t.company_id = $1 and t.document_id = $2 returning to_jsonb(t) as line',
    [tx.companyId, id],
  );
  const rows = await tx.query<{ document: Record<string, unknown> }>(
    "delete from app.documents d where d.company_id = $1 and d.id = $2 and d.direction = 'expense' and not d.ever_confirmed returning to_jsonb(d) as document",
    [tx.companyId, id],
  );
  const document = rows[0]?.document;
  return document === undefined ? null : { document, lines: lines.map((row) => row.line) };
}

// An expense taken out of another company of the person arrives in the company of the transaction, with the file
// `fileId` of this company: it awaits a confirmation with every value, note and line it had, under the same id. It is
// kept in the name of the person who moved it, linked to no counterparty (it never was), and with a later version.
export async function putExpense(tx: CompanyTx, taken: TakenExpense, fileId: string, at: Date): Promise<void> {
  const own = { company_id: tx.companyId, created_by: tx.userId };
  const document = { ...taken.document, ...own, file_id: fileId, counterparty_id: null, updated_at: at.toISOString(), version: Number(taken.document['version']) + 1 };
  await tx.query('insert into app.documents select * from jsonb_populate_record(null::app.documents, $1::jsonb)', [JSON.stringify(document)]);
  if (taken.lines.length === 0) return;
  await tx.query('insert into app.document_vat_totals select * from jsonb_populate_recordset(null::app.document_vat_totals, $1::jsonb)', [
    JSON.stringify(taken.lines.map((line) => ({ ...line, ...own }))),
  ]);
}
