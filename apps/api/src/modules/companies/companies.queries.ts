import type { IssuerInvoiceData, VatRegistration } from '@invoicely/domain/vat';
import type { CompanyListItem } from '@invoicely/shared';
import type { CompanyTx, SystemCompanyTx, WorkspaceReadTx } from '../../common/db/index.js';

// The read-only queries of module companies for other modules (ADR-0004): ready objects, not rows of its table.

// The companies of the workspace the user of the transaction has an access to (RLS), unordered and without the people:
// the list adds them and orders (ADR-0005: the read across the companies of a workspace, without app.company_id).
export async function listInWorkspace(tx: WorkspaceReadTx, workspaceId: string): Promise<Omit<CompanyListItem, 'people'>[]> {
  return tx.query<Omit<CompanyListItem, 'people'>>(
    'select id::text as id, name, eik, city from app.companies where workspace_id = $1',
    [workspaceId],
  );
}

// The workspace of the company of the transaction; null when the company is not there.
export async function workspaceOf(tx: CompanyTx): Promise<string | null> {
  const rows = await tx.query<{ workspaceId: string }>('select workspace_id::text as "workspaceId" from app.companies where id = $1', [tx.companyId]);
  return rows[0]?.workspaceId ?? null;
}

// A company as a side of a document: its name and the two numbers a document names it by.
export interface CompanyParty {
  readonly id: string;
  readonly name: string;
  readonly eik: string;
  readonly vatNumber: string | null;
}

// The companies of the workspace the user of the transaction has an access to (RLS), as sides of a document: an expense
// whose document names another of them as its recipient is moved there (ADR-0005: the read across the companies of a
// workspace).
export async function partiesInWorkspace(tx: WorkspaceReadTx, workspaceId: string): Promise<CompanyParty[]> {
  return tx.query<CompanyParty>('select id::text as id, name, eik, vat_number as "vatNumber" from app.companies where workspace_id = $1 order by id', [workspaceId]);
}

// The company as the issuer of a document (issuer_snapshot): the data an invoice carries
// (ЗДДС чл. 114, ал. 1, т. 4 and 5) with the number of the street. The company of the transaction; null when it is not
// there.
export interface CompanyIssuer extends IssuerInvoiceData {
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

// A bank account of the company a document is paid to.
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

// The bank account of the company a new document in `currency` is paid to: its main one when that is in the currency,
// else the first one in it, else its main one in another currency (the person sees the currency next to it); null
// when the company has no account.
export async function defaultBankAccount(tx: CompanyTx, currency: string): Promise<CompanyBankAccount | null> {
  const rows = await tx.query<CompanyBankAccount>(
    `select id::text as id, iban, bank_name as "bankName", currency
       from app.bank_accounts where company_id = $1
      order by currency = $2 desc, is_default desc, id limit 1`,
    [tx.companyId, currency],
  );
  return rows[0] ?? null;
}

// The VAT registration of the company (the input of isVatRegisteredOn of packages/domain), which decides the
// VAT treatments its documents may carry (module documents). The company of the transaction; null when it is not there.
export async function vatRegistration(tx: CompanyTx | SystemCompanyTx): Promise<VatRegistration | null> {
  const rows = await tx.query<VatRegistration>(
    `select vat_registered_from::text as "vatRegisteredFrom", vat_deregistered_at::text as "vatDeregisteredAt"
       from app.companies where id = $1`,
    [tx.companyId],
  );
  return rows[0] ?? null;
}
