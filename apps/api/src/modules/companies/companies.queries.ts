import type { IssuerInvoiceData, VatRegistration } from '@invoicely/domain/vat';
import type { CompanyTx, SystemCompanyTx, WorkspaceReadTx } from '../../common/db/index.js';

// The read-only queries of module companies for other modules (ADR-011): ready objects, not rows of its table.

export interface CompanyListItem {
  readonly id: string;
  readonly name: string;
  readonly eik: string;
}

// The companies of the workspace the user of the transaction has an access to (RLS), by name (ADR-0005: the read across
// the companies of a workspace, without app.company_id).
export async function listInWorkspace(tx: WorkspaceReadTx, workspaceId: string): Promise<CompanyListItem[]> {
  return tx.query<CompanyListItem>(
    'select id::text as id, name, eik from app.companies where workspace_id = $1 order by name, id',
    [workspaceId],
  );
}

// The company as the issuer of a document (INV-219; ADR-003 §7 "issuer_snapshot"): the data an invoice carries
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

// The VAT registration of the company (INV-119; the input of isVatRegisteredOn of packages/domain), which decides the
// VAT treatments its documents may carry (module documents). The company of the transaction; null when it is not there.
export async function vatRegistration(tx: CompanyTx | SystemCompanyTx): Promise<VatRegistration | null> {
  const rows = await tx.query<VatRegistration>(
    `select vat_registered_from::text as "vatRegisteredFrom", vat_deregistered_at::text as "vatDeregisteredAt"
       from app.companies where id = $1`,
    [tx.companyId],
  );
  return rows[0] ?? null;
}
