import type { CompanyDeadlineFacts } from '@invoicely/domain/calendar';
import type { CompanyInvoiceData } from '@invoicely/domain/checks';
import type { VatRegistration } from '@invoicely/domain/vat';
import type { CompanyTx, SystemCompanyTx, SystemTx, WorkspaceReadTx } from '../../common/db/index.js';

// The read-only queries of module companies for other modules (ADR-011): ready objects, not rows of its table.

export interface CompanyListItem {
  readonly id: string;
  readonly name: string;
  readonly eik: string;
}

// The companies of the workspace the user of the transaction has an access to (RLS), by name (ADR-002 §5: the read of
// the dashboard, without app.company_id).
export async function listInWorkspace(tx: WorkspaceReadTx, workspaceId: string): Promise<CompanyListItem[]> {
  return tx.query<CompanyListItem>(
    'select id::text as id, name, eik from app.companies where workspace_id = $1 order by name, id',
    [workspaceId],
  );
}

export interface CompanyFactsItem extends CompanyDeadlineFacts {
  readonly id: string;
}

// The columns of CompanyDeadlineFacts, one list for the read of one company and of the whole workspace.
const DEADLINE_FACT_COLUMNS = `start_date::text as "startDate", vat_registered_from::text as "vatRegisteredFrom",
  vat_deregistered_at::text as "vatDeregisteredAt", (settings ->> 'hasEmployees')::boolean as "hasEmployees"`;

// What decides the legal deadlines and the reminders of every company of the workspace the user has an access to
// (RLS), for „Следващите 7 дни“ of the dashboard (INV-88; the read of ADR-002 §5, without app.company_id).
export async function deadlineFactsInWorkspace(tx: WorkspaceReadTx, workspaceId: string): Promise<CompanyFactsItem[]> {
  return tx.query<CompanyFactsItem>(
    `select id::text as id, ${DEADLINE_FACT_COLUMNS} from app.companies where workspace_id = $1`,
    [workspaceId],
  );
}

// The data of the company an invoice carries (ЗДДС чл. 114, ал. 1, т. 4, 5, 7 and 8), for the check
// company.missing-invoice-data of module checks: the input of that check of packages/domain. The company of the
// transaction; null when it is not there.
export async function invoiceData(tx: CompanyTx | SystemCompanyTx): Promise<CompanyInvoiceData | null> {
  const rows = await tx.query<CompanyInvoiceData>(
    `select name, eik, street, city, postal_code as "postalCode", country, vat_number as "vatNumber",
            vat_registered_from::text as "vatRegisteredFrom"
       from app.companies where id = $1`,
    [tx.companyId],
  );
  return rows[0] ?? null;
}

// The company as the issuer of a document (INV-219; ADR-003 §7 "issuer_snapshot"): the data of `invoiceData` with the
// number of the street. The company of the transaction; null when it is not there.
export interface CompanyIssuer extends CompanyInvoiceData {
  readonly streetNumber: string | null;
}

export async function issuer(tx: CompanyTx | SystemCompanyTx): Promise<CompanyIssuer | null> {
  const rows = await tx.query<CompanyIssuer>(
    `select name, eik, street, street_no as "streetNumber", city, postal_code as "postalCode", country,
            vat_number as "vatNumber", vat_registered_from::text as "vatRegisteredFrom"
       from app.companies where id = $1`,
    [tx.companyId],
  );
  return rows[0] ?? null;
}

// A bank account of the company a document is paid to (INV-219).
export interface CompanyBankAccount {
  readonly id: string;
  readonly iban: string;
  readonly bankName: string;
  readonly currency: string;
}

// The bank account `id` of the company of the transaction; null when the company has none.
export async function bankAccount(tx: CompanyTx, id: string): Promise<CompanyBankAccount | null> {
  const rows = await tx.query<CompanyBankAccount>(
    `select id::text as id, iban, bank_name as "bankName", currency
       from app.bank_accounts where company_id = $1 and id = $2`,
    [tx.companyId, id],
  );
  return rows[0] ?? null;
}

// What decides the legal deadlines of the company (INV-86; the input of companyDeadlines of packages/domain): the start
// date, the VAT registration and "Има служители". The company of the transaction; null when it is not there.
export async function deadlineFacts(tx: CompanyTx | SystemCompanyTx): Promise<CompanyDeadlineFacts | null> {
  const rows = await tx.query<CompanyDeadlineFacts>(
    `select ${DEADLINE_FACT_COLUMNS} from app.companies where id = $1`,
    [tx.companyId],
  );
  return rows[0] ?? null;
}

// The VAT registration of the company (INV-119; the input of isVatRegisteredOn of packages/domain), which decides the
// VAT treatments its documents may carry. The company of the transaction; null when it is not there.
export async function vatRegistration(tx: CompanyTx | SystemCompanyTx): Promise<VatRegistration | null> {
  const rows = await tx.query<VatRegistration>(
    `select vat_registered_from::text as "vatRegisteredFrom", vat_deregistered_at::text as "vatDeregisteredAt"
       from app.companies where id = $1`,
    [tx.companyId],
  );
  return rows[0] ?? null;
}

// The ids of every company, for the jobs of the night (tasks.nightly, INV-86): only a transaction of the system, through
// the function of migration 0022 (RLS shows the system no company without app.company_id).
export async function idsForJobs(tx: SystemTx): Promise<string[]> {
  const rows = await tx.query<{ id: string }>('select id::text as id from app.company_ids_for_jobs() as id');
  return rows.map((r) => r.id);
}

// The ids of the companies of one workspace, for its work of the day (INV-221): only a transaction of the system,
// through the function of migration 0027.
export async function idsOfWorkspaceForJobs(tx: SystemTx, workspaceId: string): Promise<string[]> {
  const rows = await tx.query<{ id: string }>('select id::text as id from app.company_ids_for_jobs($1::uuid) as id', [workspaceId]);
  return rows.map((r) => r.id);
}
